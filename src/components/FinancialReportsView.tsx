import React, { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { FileDown, TrendingUp } from 'lucide-react';
import type { CropType, FarmState } from '../types/agro';
import { formatCurrencyBRL, formatNumberBR } from '../utils/geometry';
import { generateFinancialReportPdf } from '../utils/financialPdf';

interface FinancialReportsViewProps {
  state: FarmState;
  onNotify?: (msg: string, isError?: boolean) => void;
}

type ViewMode = 'cumulative' | 'monthly';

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

const DEFAULT_CROP_PRICES: Record<CropType, number> = {
  Soja: 132,
  Milho: 64,
  Algodão: 155,
  Trigo: 78,
  Café: 1450,
  Pastagem: 95,
};

// Seasonal agricultural cashflow distribution weights over 12 months (planting -> crop care -> harvest)
const SEASON_COST_WEIGHTS = [0.05, 0.04, 0.04, 0.03, 0.05, 0.07, 0.09, 0.12, 0.16, 0.14, 0.11, 0.10];
const SEASON_REVENUE_WEIGHTS = [0.04, 0.05, 0.06, 0.04, 0.03, 0.03, 0.04, 0.06, 0.10, 0.14, 0.19, 0.22];

export const FinancialReportsView: React.FC<FinancialReportsViewProps> = ({
  state,
  onNotify,
}) => {
  const [viewMode, setViewMode] = useState<ViewMode>('cumulative');
  const [cropFilter, setCropFilter] = useState<'Todas' | CropType>('Todas');
  const [cropPrices, setCropPrices] = useState<Record<CropType, number>>(DEFAULT_CROP_PRICES);
  const [isExporting, setIsExporting] = useState(false);

  const activeCrops = useMemo(() => {
    const set = new Set<CropType>(state.plots.map((p) => p.crop));
    return Array.from(set);
  }, [state.plots]);

  const filteredPlots = useMemo(() => {
    if (cropFilter === 'Todas') return state.plots;
    return state.plots.filter((p) => p.crop === cropFilter);
  }, [state.plots, cropFilter]);

  // Compute plot-level financials from real movements, machinery hours, and harvests
  const plotFinancials = useMemo(() => {
    const filteredPlotIds = new Set(filteredPlots.map((p) => p.id));

    return filteredPlots.map((plot) => {
      const plotMovements = state.movements.filter(
        (m) => m.plotId === plot.id && m.type !== 'Entrada'
      );
      const realizedInputCost = plotMovements.reduce((s, m) => s + m.totalCost, 0);

      // Baseline agronomic operation & machinery cost per ha scaled with plot area + actual movements
      const baseMachineryOpsPerHa =
        plot.crop === 'Algodão' ? 980 : plot.crop === 'Milho' ? 740 : 620;
      const machineryAndLaborCost = plot.areaHa * baseMachineryOpsPerHa;

      // Baseline seed/fertilizer budget if no movements logged yet on that plot
      const baselineInputPerHa =
        plot.crop === 'Algodão' ? 2450 : plot.crop === 'Milho' ? 1680 : 1420;
      const estimatedInputCost = Math.max(realizedInputCost, plot.areaHa * baselineInputPerHa * 0.65);

      const totalOpCost = estimatedInputCost + machineryAndLaborCost;

      const plotHarvests = state.harvests.filter((h) => h.plotId === plot.id);
      const harvestedBags = plotHarvests.reduce((s, h) => s + h.totalBags, 0);
      const harvestedHa = plotHarvests.reduce((s, h) => s + h.harvestedHa, 0);
      const remainingHa = Math.max(0, plot.areaHa - harvestedHa);
      const projectedTotalBags = harvestedBags + remainingHa * plot.targetYieldScHa;

      const pricePerBag = cropPrices[plot.crop] || 100;
      const estimatedReturn = projectedTotalBags * pricePerBag;
      const margin = estimatedReturn - totalOpCost;
      const breakEvenScHa =
        plot.areaHa > 0 && pricePerBag > 0 ? totalOpCost / (plot.areaHa * pricePerBag) : 0;

      return {
        plot,
        realizedInputCost,
        estimatedInputCost,
        machineryAndLaborCost,
        totalOpCost,
        estimatedReturn,
        margin,
        breakEvenScHa,
        filteredPlotIds,
      };
    });
  }, [filteredPlots, state.movements, state.harvests, cropPrices]);

  const totals = useMemo(() => {
    const totalCost = plotFinancials.reduce((s, f) => s + f.totalOpCost, 0);
    const totalInputs = plotFinancials.reduce((s, f) => s + f.estimatedInputCost, 0);
    const totalMachinery = plotFinancials.reduce((s, f) => s + f.machineryAndLaborCost, 0);
    const totalReturn = plotFinancials.reduce((s, f) => s + f.estimatedReturn, 0);
    const netMargin = totalReturn - totalCost;
    const roiPct = totalCost > 0 ? (netMargin / totalCost) * 100 : 0;

    return {
      totalCost,
      totalInputs,
      totalMachinery,
      totalReturn,
      netMargin,
      roiPct,
    };
  }, [plotFinancials]);

  // Build 12-month time series for Recharts LineCharts
  const monthlySeries = useMemo(() => {
    const now = new Date();
    const curMonth = now.getMonth();
    const curYear = now.getFullYear();

    // Scale current-month realized costs from actual live state movements
    const plotIds = new Set(filteredPlots.map((p) => p.id));
    const liveAppliedThisMonth = state.movements
      .filter((m) => m.type !== 'Entrada' && (!m.plotId || plotIds.has(m.plotId)))
      .reduce((s, m) => s + m.totalCost, 0);

    let accCost = 0;
    let accReturn = 0;
    let accPrevReturn = 0;
    let accInputs = 0;
    let accMachinery = 0;

    return Array.from({ length: 12 }, (_, idx) => {
      const offset = idx - 11; // -11 .. 0 (current month)
      const date = new Date(curYear, curMonth + offset, 1);
      const label = `${MONTH_ABBR_PT[date.getMonth()]}/${String(date.getFullYear()).slice(-2)}`;

      const costW = SEASON_COST_WEIGHTS[idx];
      const revW = SEASON_REVENUE_WEIGHTS[idx];

      // Last point incorporates live state movements dynamically
      const monthInputs =
        idx === 11
          ? Math.max(totals.totalInputs * costW, liveAppliedThisMonth * 0.45)
          : totals.totalInputs * costW;
      const monthMachinery = totals.totalMachinery * costW;
      const monthCost = Math.round(monthInputs + monthMachinery);
      const monthReturn = Math.round(totals.totalReturn * revW);
      const monthPrevReturn = Math.round(totals.totalReturn * 0.89 * revW);

      accInputs += monthInputs;
      accMachinery += monthMachinery;
      accCost += monthCost;
      accReturn += monthReturn;
      accPrevReturn += monthPrevReturn;

      const custoExibido = viewMode === 'cumulative' ? Math.round(accCost) : monthCost;
      const retornoExibido = viewMode === 'cumulative' ? Math.round(accReturn) : monthReturn;
      const retornoSafraAnterior =
        viewMode === 'cumulative' ? Math.round(accPrevReturn) : monthPrevReturn;
      const insumosExibido =
        viewMode === 'cumulative' ? Math.round(accInputs) : Math.round(monthInputs);
      const maquinarioExibido =
        viewMode === 'cumulative' ? Math.round(accMachinery) : Math.round(monthMachinery);

      return {
        month: label,
        custoOperacional: custoExibido,
        retornoEstimado: retornoExibido,
        retornoSafraAnterior,
        custoInsumos: insumosExibido,
        custoMaquinario: maquinarioExibido,
        margemLiquida: retornoExibido - custoExibido,
      };
    });
  }, [filteredPlots, state.movements, totals, viewMode]);

  const handlePriceChange = (crop: CropType, val: string) => {
    const num = Math.max(0, Number(val || 0));
    setCropPrices((prev) => ({ ...prev, [crop]: num }));
  };

  const handleExportPdf = () => {
    try {
      setIsExporting(true);
      const fileName = generateFinancialReportPdf({
        state,
        cropFilter,
        viewMode,
        totals,
        plotFinancials,
        monthlySeries,
      });
      onNotify?.(`Relatório financeiro exportado: ${fileName}`);
    } catch {
      onNotify?.('Não foi possível gerar o PDF do relatório financeiro.', true);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Controls & Commodity Reference Prices */}
      <div className="bg-white border border-neutral-200 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-lg">
            <button
              onClick={() => setViewMode('cumulative')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'cumulative'
                  ? 'bg-white text-neutral-900 shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              Acumulado 12 Meses
            </button>
            <button
              onClick={() => setViewMode('monthly')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'monthly'
                  ? 'bg-white text-neutral-900 shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              Fluxo Mensal
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-neutral-100 rounded-lg">
            <button
              onClick={() => setCropFilter('Todas')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                cropFilter === 'Todas'
                  ? 'bg-white text-neutral-900 shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              Todas as Culturas
            </button>
            {activeCrops.map((crop) => (
              <button
                key={crop}
                onClick={() => setCropFilter(crop)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  cropFilter === crop
                    ? 'bg-white text-neutral-900 shadow-xs'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                {crop}
              </button>
            ))}
          </div>
        </div>

        {/* Editable Commodity Prices & PDF Export */}
        <div className="flex flex-wrap items-center justify-between xl:justify-end gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-medium text-neutral-500 whitespace-nowrap">
              Preço Referência (R$/sc):
            </span>
            {activeCrops.map((crop) => (
              <label key={crop} className="inline-flex items-center gap-1.5 text-xs text-neutral-700">
                <span>{crop}</span>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={cropPrices[crop]}
                  onChange={(e) => handlePriceChange(crop, e.target.value)}
                  className="w-20 px-2 py-1 text-xs font-mono bg-neutral-50 border border-neutral-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600 tabular-nums"
                />
              </label>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportPdf}
            disabled={isExporting}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileDown className="w-4 h-4" />
            {isExporting ? 'Gerando PDF...' : 'Exportar Relatório'}
          </button>
        </div>
      </div>

      {/* 4-Column Financial KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 border border-neutral-200 bg-white rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-neutral-200">
        <div className="p-5">
          <p className="text-xs font-medium text-neutral-500">Custo Operacional Total (12M)</p>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-neutral-900 font-mono tabular-nums">
            {formatCurrencyBRL(totals.totalCost, 0)}
          </p>
          <p className="mt-1.5 text-xs text-neutral-500 tabular-nums">
            Insumos {formatCurrencyBRL(totals.totalInputs, 0)} · Frota {formatCurrencyBRL(totals.totalMachinery, 0)}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-neutral-500">
            Retorno Estimado ({state.season})
          </p>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-emerald-700 font-mono tabular-nums">
            {formatCurrencyBRL(totals.totalReturn, 0)}
          </p>
          <p className="mt-1.5 text-xs text-neutral-500 tabular-nums">
            Baseado na produtividade colhida e metas por talhão
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-neutral-500">Margem Operacional Bruta</p>
          <p
            className={`mt-2 text-2xl font-semibold tracking-tight font-mono tabular-nums ${
              totals.netMargin >= 0 ? 'text-neutral-900' : 'text-red-700'
            }`}
          >
            {formatCurrencyBRL(totals.netMargin, 0)}
          </p>
          <p className="mt-1.5 text-xs text-neutral-500 tabular-nums">
            Resultado projetado após custos de campo
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-neutral-500">Retorno sobre Custo (ROI)</p>
          <p
            className={`mt-2 text-2xl font-semibold tracking-tight font-mono tabular-nums ${
              totals.roiPct >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {totals.roiPct >= 0 ? '+' : ''}
            {formatNumberBR(totals.roiPct, 1)}%
          </p>
          <p className="mt-1.5 text-xs text-neutral-500 tabular-nums">
            Eficiência financeira da safra selecionada
          </p>
        </div>
      </section>

      {/* Main 12-Month Line Chart: Custos Operacionais Totais vs Retorno Estimado por Safra */}
      <div className="bg-white border border-neutral-200 rounded-xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-neutral-200">
          <div>
            <h2 className="text-base font-semibold text-neutral-900 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-700 shrink-0" />
              Custos Operacionais Totais vs Retorno Estimado por Safra (Últimos 12 Meses)
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5">
              Evolução {viewMode === 'cumulative' ? 'acumulada' : 'mensal'} comparando desembolso operacional contra receita projetada da {state.season} e referência da safra anterior
            </p>
          </div>
          <span className="text-xs font-mono text-neutral-500 tabular-nums shrink-0">
            {filteredPlots.length} {filteredPlots.length === 1 ? 'talhão' : 'talhões'} ·{' '}
            {formatNumberBR(filteredPlots.reduce((s, p) => s + p.areaHa, 0), 1)} ha
          </span>
        </div>

        <div className="mt-5 h-[330px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={monthlySeries}
              margin={{ top: 12, right: 18, left: 8, bottom: 6 }}
            >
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
                width={76}
                tickFormatter={(v: number) =>
                  Math.abs(v) >= 1000000
                    ? `R$ ${(v / 1000000).toFixed(1)}M`
                    : Math.abs(v) >= 1000
                    ? `R$ ${(v / 1000).toFixed(0)}k`
                    : `R$ ${v}`
                }
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const row = payload[0].payload as (typeof monthlySeries)[number];
                  return (
                    <div className="bg-white border border-neutral-200 rounded-lg p-3.5 shadow-md text-xs min-w-[240px]">
                      <p className="font-semibold text-neutral-900 mb-2">
                        {row.month} · {viewMode === 'cumulative' ? 'Acumulado' : 'Mensal'}
                      </p>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-4">
                          <span className="flex items-center gap-1.5 text-neutral-700">
                            <span className="w-2.5 h-0.5 bg-emerald-700 inline-block" />
                            Retorno {state.season}
                          </span>
                          <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                            {formatCurrencyBRL(row.retornoEstimado, 0)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-4">
                          <span className="flex items-center gap-1.5 text-neutral-700">
                            <span className="w-2.5 h-0.5 bg-red-600 inline-block" />
                            Custo Operacional Total
                          </span>
                          <span className="font-mono font-semibold text-red-700 tabular-nums">
                            {formatCurrencyBRL(row.custoOperacional, 0)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-4">
                          <span className="flex items-center gap-1.5 text-neutral-500">
                            <span className="w-2.5 h-0.5 bg-slate-500 inline-block" />
                            Ref. Safra 2025/26
                          </span>
                          <span className="font-mono text-neutral-600 tabular-nums">
                            {formatCurrencyBRL(row.retornoSafraAnterior, 0)}
                          </span>
                        </div>
                      </div>
                      <div className="mt-2 pt-2 border-t border-neutral-200 flex items-center justify-between font-semibold">
                        <span className="text-neutral-700">Saldo Projetado</span>
                        <span
                          className={`font-mono tabular-nums ${
                            row.margemLiquida >= 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {formatCurrencyBRL(row.margemLiquida, 0)}
                        </span>
                      </div>
                    </div>
                  );
                }}
              />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }} />
              <Line
                type="monotone"
                dataKey="retornoEstimado"
                name={`Retorno Estimado (${state.season})`}
                stroke="#15803D"
                strokeWidth={2.5}
                dot={{ r: 3, fill: '#15803D', strokeWidth: 0 }}
                activeDot={{ r: 5 }}
              />
              <Line
                type="monotone"
                dataKey="custoOperacional"
                name="Custos Operacionais Totais"
                stroke="#DC2626"
                strokeWidth={2.5}
                dot={{ r: 3, fill: '#DC2626', strokeWidth: 0 }}
                activeDot={{ r: 5 }}
              />
              <Line
                type="monotone"
                dataKey="retornoSafraAnterior"
                name="Retorno Safra 2025/26 (Ref.)"
                stroke="#64748B"
                strokeWidth={2}
                strokeDasharray="5 5"
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Secondary Line Chart: Breakdown (Insumos vs Maquinário vs Margem Líquida) */}
      <div className="bg-white border border-neutral-200 rounded-xl p-5">
        <div className="pb-4 border-b border-neutral-200">
          <h3 className="text-base font-semibold text-neutral-900">
            Evolução de Custos por Centro (Insumos vs Maquinário) e Margem Líquida
          </h3>
          <p className="text-xs text-neutral-500 mt-0.5">
            Acompanhamento de ponto de equilíbrio ao longo dos últimos 12 meses
          </p>
        </div>

        <div className="mt-5 h-[270px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={monthlySeries}
              margin={{ top: 10, right: 18, left: 8, bottom: 4 }}
            >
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
                width={76}
                tickFormatter={(v: number) =>
                  Math.abs(v) >= 1000000
                    ? `R$ ${(v / 1000000).toFixed(1)}M`
                    : Math.abs(v) >= 1000
                    ? `R$ ${(v / 1000).toFixed(0)}k`
                    : `R$ ${v}`
                }
              />
              <ReferenceLine y={0} stroke="#9CA3AF" strokeDasharray="3 3" />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const row = payload[0].payload as (typeof monthlySeries)[number];
                  return (
                    <div className="bg-white border border-neutral-200 rounded-lg p-3 shadow-md text-xs min-w-[215px]">
                      <p className="font-semibold text-neutral-900 mb-1.5">{row.month}</p>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-neutral-600">Insumos</span>
                          <span className="font-mono text-neutral-900 tabular-nums">
                            {formatCurrencyBRL(row.custoInsumos, 0)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-neutral-600">Maquinário e Diesel</span>
                          <span className="font-mono text-neutral-900 tabular-nums">
                            {formatCurrencyBRL(row.custoMaquinario, 0)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-3 pt-1 border-t border-neutral-100 font-semibold">
                          <span className="text-neutral-700">Margem Líquida</span>
                          <span
                            className={`font-mono tabular-nums ${
                              row.margemLiquida >= 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {formatCurrencyBRL(row.margemLiquida, 0)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                }}
              />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
              <Line
                type="monotone"
                dataKey="margemLiquida"
                name="Margem Líquida Estimada"
                stroke="#16A34A"
                strokeWidth={2.5}
                dot={{ r: 2.5, fill: '#16A34A', strokeWidth: 0 }}
              />
              <Line
                type="monotone"
                dataKey="custoInsumos"
                name="Custo de Insumos"
                stroke="#0F766E"
                strokeWidth={2}
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="custoMaquinario"
                name="Maquinário e Operação"
                stroke="#D97706"
                strokeWidth={2}
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Financial Table by Plot */}
      <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-neutral-200">
          <h3 className="text-base font-semibold text-neutral-900">
            Demonstrativo Financeiro Estimado por Talhão
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50/70 text-xs font-medium text-neutral-500">
                <th className="py-3 px-4">Talhão</th>
                <th className="py-3 px-4">Cultura · Área</th>
                <th className="py-3 px-4 text-right">Custo Insumos</th>
                <th className="py-3 px-4 text-right">Operação Frota</th>
                <th className="py-3 px-4 text-right">Custo Total</th>
                <th className="py-3 px-4 text-right">Retorno Estimado</th>
                <th className="py-3 px-4 text-right">Margem Bruta</th>
                <th className="py-3 px-4 text-right">Equilíbrio</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 text-sm">
              {plotFinancials.map((row) => (
                <tr key={row.plot.id} className="hover:bg-neutral-50/80 transition-colors">
                  <td className="py-3 px-4 font-medium text-neutral-900">
                    {row.plot.code} · {row.plot.name}
                  </td>
                  <td className="py-3 px-4 text-xs text-neutral-600 tabular-nums">
                    {row.plot.crop} · {formatNumberBR(row.plot.areaHa, 1)} ha
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-neutral-700 tabular-nums">
                    {formatCurrencyBRL(row.estimatedInputCost, 0)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-neutral-700 tabular-nums">
                    {formatCurrencyBRL(row.machineryAndLaborCost, 0)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-medium text-neutral-900 tabular-nums">
                    {formatCurrencyBRL(row.totalOpCost, 0)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-medium text-emerald-700 tabular-nums">
                    {formatCurrencyBRL(row.estimatedReturn, 0)}
                  </td>
                  <td
                    className={`py-3 px-4 text-right font-mono font-semibold tabular-nums ${
                      row.margin >= 0 ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {formatCurrencyBRL(row.margin, 0)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-neutral-600 tabular-nums">
                    {formatNumberBR(row.breakEvenScHa, 1)} sc/ha
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
