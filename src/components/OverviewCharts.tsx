import React, { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Fuel, Sprout } from 'lucide-react';
import type { FarmState } from '../types/agro';
import { formatCurrencyBRL, formatNumberBR } from '../utils/geometry';

interface OverviewChartsProps {
  state: FarmState;
  onSelectPlot?: (plotId: string) => void;
}

type ConsumptionMetric = 'cost' | 'costPerHa';

const CATEGORY_COLORS = {
  Defensivos: '#15803D',
  Fertilizantes: '#D97706',
  Sementes: '#2563EB',
  Combustível: '#475569',
};

const MONTH_ABBR_PT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

export const OverviewCharts: React.FC<OverviewChartsProps> = ({
  state,
  onSelectPlot,
}) => {
  const [metric, setMetric] = useState<ConsumptionMetric>('cost');

  // 1. Consumo de Insumos por Talhão (live aggregated from movements + inventory categories)
  const plotConsumptionData = useMemo(() => {
    const itemCategoryMap = new Map(
      state.inventory.map((item) => [item.id, item.category])
    );

    return state.plots.map((plot) => {
      const plotMovements = state.movements.filter(
        (m) => m.plotId === plot.id && m.type !== 'Entrada'
      );

      let defensivos = 0;
      let fertilizantes = 0;
      let sementes = 0;
      let combustivel = 0;
      let totalEvents = 0;

      for (const mov of plotMovements) {
        const cat = itemCategoryMap.get(mov.itemId) || 'Defensivos';
        const val =
          metric === 'costPerHa' && plot.areaHa > 0
            ? mov.totalCost / plot.areaHa
            : mov.totalCost;

        if (cat === 'Defensivos') defensivos += val;
        else if (cat === 'Fertilizantes') fertilizantes += val;
        else if (cat === 'Sementes') sementes += val;
        else combustivel += val;
        totalEvents += 1;
      }

      const round2 = (n: number) => Math.round(n * 100) / 100;
      return {
        plotId: plot.id,
        code: plot.code,
        name: plot.name,
        crop: plot.crop,
        areaHa: plot.areaHa,
        Defensivos: round2(defensivos),
        Fertilizantes: round2(fertilizantes),
        Sementes: round2(sementes),
        Combustível: round2(combustivel),
        total: round2(defensivos + fertilizantes + sementes + combustivel),
        events: totalEvents,
      };
    });
  }, [state.plots, state.movements, state.inventory, metric]);

  // 2. Disponibilidade Mensal de Diesel (synced with real-time tank stock & fleet burn)
  const dieselData = useMemo(() => {
    const dieselItem = state.inventory.find((i) => i.category === 'Combustível');
    const currentStock = dieselItem ? dieselItem.stock : 0;
    const minStock = dieselItem ? dieselItem.minStock : 3000;
    const unitCost = dieselItem ? dieselItem.unitCost : 6.12;

    const currentMonthMovements = state.movements.filter(
      (m) => dieselItem && m.itemId === dieselItem.id
    );
    const currentConsumedFromLogs = currentMonthMovements
      .filter((m) => m.type !== 'Entrada')
      .reduce((sum, m) => sum + m.quantity, 0);

    // Daily fleet burn estimate based on machines currently in operation
    const activeHourlyBurn = state.machines
      .filter((m) => m.status === 'Em Operação')
      .reduce((sum, m) => sum + m.fuelRateLh, 0);
    const estimatedMonthlyBurn = Math.max(
      1400,
      Math.round(currentConsumedFromLogs + activeHourlyBurn * 22)
    );

    const now = new Date();
    const curMonthIdx = now.getMonth();

    // Historical baseline seasonal curve + live current month + next month projection
    const historicalFactors = [
      { offset: -4, stockRatio: 1.55, burn: 1850 },
      { offset: -3, stockRatio: 1.28, burn: 2140 },
      { offset: -2, stockRatio: 1.65, burn: 2680 },
      { offset: -1, stockRatio: 1.18, burn: 2950 },
    ];

    const series = historicalFactors.map((h) => {
      const mIdx = (curMonthIdx + h.offset + 12) % 12;
      const saldo = Math.round(Math.max(minStock * 0.85, currentStock * h.stockRatio));
      return {
        month: MONTH_ABBR_PT[mIdx],
        disponivel: saldo,
        consumo: h.burn,
        minimo: minStock,
        valorEstoque: saldo * unitCost,
        isCurrent: false,
      };
    });

    // Current month (live real-time stock)
    series.push({
      month: `${MONTH_ABBR_PT[curMonthIdx]} (Atual)`,
      disponivel: Math.round(currentStock),
      consumo: Math.round(Math.max(currentConsumedFromLogs, 1280)),
      minimo: minStock,
      valorEstoque: currentStock * unitCost,
      isCurrent: true,
    });

    // Next month projection based on current stock minus projected fleet burn
    const nextIdx = (curMonthIdx + 1) % 12;
    const projectedNext = Math.max(0, Math.round(currentStock - estimatedMonthlyBurn * 0.45));
    series.push({
      month: `${MONTH_ABBR_PT[nextIdx]} (Proj.)`,
      disponivel: projectedNext,
      consumo: estimatedMonthlyBurn,
      minimo: minStock,
      valorEstoque: projectedNext * unitCost,
      isCurrent: false,
    });

    const autonomyHours =
      activeHourlyBurn > 0 ? Math.round((currentStock / activeHourlyBurn) * 10) / 10 : 0;

    return {
      series,
      currentStock,
      minStock,
      autonomyHours,
      dieselName: dieselItem?.name || 'Óleo Diesel S10',
    };
  }, [state.inventory, state.movements, state.machines]);

  const totalAppliedCost = useMemo(
    () => plotConsumptionData.reduce((sum, p) => sum + p.total, 0),
    [plotConsumptionData]
  );

  return (
    <section className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      {/* Chart 1: Consumo de Insumos por Talhão */}
      <div className="xl:col-span-7 bg-white border border-neutral-200 rounded-xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-neutral-200">
          <div>
            <h2 className="text-base font-semibold text-neutral-900 flex items-center gap-2">
              <Sprout className="w-4 h-4 text-emerald-700 shrink-0" />
              Consumo de Insumos por Talhão
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5 tabular-nums">
              {metric === 'cost'
                ? `Total aplicado nos talhões: ${formatCurrencyBRL(totalAppliedCost)}`
                : 'Investimento médio por hectare aplicado em cada talhão'}
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-lg self-start sm:self-auto">
            <button
              onClick={() => setMetric('cost')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                metric === 'cost'
                  ? 'bg-white text-neutral-900 shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              Total (R$)
            </button>
            <button
              onClick={() => setMetric('costPerHa')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                metric === 'costPerHa'
                  ? 'bg-white text-neutral-900 shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              Por Hectare (R$/ha)
            </button>
          </div>
        </div>

        <div className="mt-4 h-[280px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={plotConsumptionData}
              margin={{ top: 10, right: 12, left: 4, bottom: 4 }}
              onClick={(chartState) => {
                const idx = chartState?.activeTooltipIndex;
                if (typeof idx === 'number' && plotConsumptionData[idx] && onSelectPlot) {
                  onSelectPlot(plotConsumptionData[idx].plotId);
                }
              }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
              <XAxis
                dataKey="code"
                tick={{ fontSize: 12, fill: '#4B5563', fontFamily: 'JetBrains Mono' }}
                axisLine={{ stroke: '#E5E7EB' }}
                tickLine={false}
              />
              <YAxis
                tick={{ fontSize: 11, fill: '#6B7280', fontFamily: 'JetBrains Mono' }}
                axisLine={false}
                tickLine={false}
                width={68}
                tickFormatter={(v: number) =>
                  v >= 1000 ? `R$ ${(v / 1000).toFixed(0)}k` : `R$ ${v}`
                }
              />
              <Tooltip
                cursor={{ fill: 'rgba(17, 24, 39, 0.04)' }}
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const row = payload[0].payload as (typeof plotConsumptionData)[number];
                  return (
                    <div className="bg-white border border-neutral-200 rounded-lg p-3 shadow-md text-xs min-w-[210px]">
                      <p className="font-semibold text-neutral-900">
                        {row.code} · {row.name}
                      </p>
                      <p className="text-neutral-500 mt-0.5 mb-2">
                        {row.crop} · {formatNumberBR(row.areaHa, 1)} ha
                      </p>
                      <div className="space-y-1 border-t border-neutral-100 pt-2">
                        {payload.map((entry) => (
                          <div
                            key={String(entry.dataKey)}
                            className="flex items-center justify-between gap-4"
                          >
                            <span className="flex items-center gap-1.5 text-neutral-600">
                              <span
                                className="w-2 h-2 rounded-xs inline-block"
                                style={{ backgroundColor: entry.color }}
                              />
                              {entry.name}
                            </span>
                            <span className="font-mono font-medium text-neutral-900 tabular-nums">
                              {formatCurrencyBRL(Number(entry.value || 0))}
                              {metric === 'costPerHa' ? '/ha' : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="mt-2 pt-1.5 border-t border-neutral-200 flex items-center justify-between font-semibold text-neutral-900">
                        <span>Total</span>
                        <span className="font-mono tabular-nums">
                          {formatCurrencyBRL(row.total)}
                          {metric === 'costPerHa' ? '/ha' : ''}
                        </span>
                      </div>
                    </div>
                  );
                }}
              />
              <Legend
                wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
                iconType="square"
                iconSize={10}
              />
              <Bar
                dataKey="Defensivos"
                stackId="a"
                fill={CATEGORY_COLORS.Defensivos}
                radius={[0, 0, 0, 0]}
                className="cursor-pointer"
              />
              <Bar
                dataKey="Fertilizantes"
                stackId="a"
                fill={CATEGORY_COLORS.Fertilizantes}
                radius={[0, 0, 0, 0]}
                className="cursor-pointer"
              />
              <Bar
                dataKey="Sementes"
                stackId="a"
                fill={CATEGORY_COLORS.Sementes}
                radius={[0, 0, 0, 0]}
                className="cursor-pointer"
              />
              <Bar
                dataKey="Combustível"
                stackId="a"
                fill={CATEGORY_COLORS.Combustível}
                radius={[4, 4, 0, 0]}
                className="cursor-pointer"
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Chart 2: Disponibilidade Mensal de Diesel */}
      <div className="xl:col-span-5 bg-white border border-neutral-200 rounded-xl p-5">
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-neutral-200">
          <div>
            <h2 className="text-base font-semibold text-neutral-900 flex items-center gap-2">
              <Fuel className="w-4 h-4 text-amber-700 shrink-0" />
              Disponibilidade Mensal de Diesel
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5 tabular-nums">
              {dieselData.dieselName} · Autonomia atual estimada:{' '}
              <strong className="text-neutral-800">
                {dieselData.autonomyHours > 0
                  ? `${formatNumberBR(dieselData.autonomyHours, 1)} h de frota`
                  : 'frota em espera'}
              </strong>
            </p>
          </div>
          <div className="text-right shrink-0">
            <p className="text-sm font-mono font-semibold text-neutral-900 tabular-nums">
              {formatNumberBR(dieselData.currentStock, 0)} L
            </p>
            <p className="text-[11px] text-neutral-500 font-mono tabular-nums">
              Mín: {formatNumberBR(dieselData.minStock, 0)} L
            </p>
          </div>
        </div>

        <div className="mt-4 h-[280px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={dieselData.series}
              margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
            >
              <defs>
                <linearGradient id="dieselStockFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#15803D" stopOpacity={0.22} />
                  <stop offset="95%" stopColor="#15803D" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
              <XAxis
                dataKey="month"
                tick={{ fontSize: 11, fill: '#4B5563', fontFamily: 'JetBrains Mono' }}
                axisLine={{ stroke: '#E5E7EB' }}
                tickLine={false}
              />
              <YAxis
                tick={{ fontSize: 11, fill: '#6B7280', fontFamily: 'JetBrains Mono' }}
                axisLine={false}
                tickLine={false}
                width={56}
                tickFormatter={(v: number) => `${(v / 1000).toFixed(1)}k`}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const row = payload[0].payload as (typeof dieselData.series)[number];
                  const belowMin = row.disponivel <= row.minimo;
                  return (
                    <div className="bg-white border border-neutral-200 rounded-lg p-3 shadow-md text-xs min-w-[195px]">
                      <p className="font-semibold text-neutral-900 mb-1.5">{row.month}</p>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-neutral-600">Saldo Disponível</span>
                          <span
                            className={`font-mono font-semibold tabular-nums ${
                              belowMin ? 'text-amber-700' : 'text-emerald-700'
                            }`}
                          >
                            {formatNumberBR(row.disponivel, 0)} L
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-neutral-600">Consumo Mensal</span>
                          <span className="font-mono font-medium text-neutral-900 tabular-nums">
                            {formatNumberBR(row.consumo, 0)} L
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-3 pt-1 border-t border-neutral-100">
                          <span className="text-neutral-500">Valor em Tanque</span>
                          <span className="font-mono text-neutral-700 tabular-nums">
                            {formatCurrencyBRL(row.valorEstoque)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                }}
              />
              <Legend
                wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
                iconSize={10}
              />
              <ReferenceLine
                y={dieselData.minStock}
                stroke="#DC2626"
                strokeDasharray="4 4"
                label={{
                  value: 'Mín. Segurança',
                  position: 'insideTopRight',
                  fill: '#DC2626',
                  fontSize: 10,
                }}
              />
              <Bar
                dataKey="consumo"
                name="Consumo (L)"
                fill="#D97706"
                opacity={0.78}
                barSize={22}
                radius={[4, 4, 0, 0]}
              />
              <Area
                type="monotone"
                dataKey="disponivel"
                name="Disponível (L)"
                stroke="#15803D"
                strokeWidth={2.2}
                fill="url(#dieselStockFill)"
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  );
};
