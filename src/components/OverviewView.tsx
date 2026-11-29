import React from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  MapPin,
  Tractor,
} from 'lucide-react';
import type { ActiveTab, FarmState, FieldPlot } from '../types/agro';
import type { FarmPermissions } from '../utils/permissions';
import {
  formatCurrencyBRL,
  formatDateTimeBR,
  formatNumberBR,
  getPolygonCentroid,
  pointsToSvgString,
} from '../utils/geometry';
import { OverviewCharts } from './OverviewCharts';
import { WeatherForecastCard } from './WeatherForecastCard';

interface OverviewViewProps {
  state: FarmState;
  permissions: FarmPermissions;
  onNavigate: (tab: ActiveTab, plotId?: string) => void;
  onOpenQuickMovement: () => void;
  onStartPurchase?: (itemId: string) => void;
}

const CROP_FILL: Record<string, string> = {
  Soja: 'rgba(22, 163, 74, 0.28)',
  Milho: 'rgba(217, 119, 6, 0.26)',
  Algodão: 'rgba(37, 99, 235, 0.22)',
  Trigo: 'rgba(180, 83, 9, 0.24)',
  Café: 'rgba(120, 53, 15, 0.25)',
  Pastagem: 'rgba(101, 163, 13, 0.25)',
};

const CROP_STROKE: Record<string, string> = {
  Soja: '#15803D',
  Milho: '#B45309',
  Algodão: '#1D4ED8',
  Trigo: '#92400E',
  Café: '#78350F',
  Pastagem: '#4D7C0F',
};

export const OverviewView: React.FC<OverviewViewProps> = ({
  state,
  permissions,
  onNavigate,
  onOpenQuickMovement,
  onStartPurchase,
}) => {
  const canOpenMap = permissions.allowedTabs.includes('map');
  const canOpenInventory = permissions.allowedTabs.includes('inventory');
  const canOpenMachinery = permissions.allowedTabs.includes('machinery');
  const totalHa = state.plots.reduce((sum, p) => sum + p.areaHa, 0);
  const lowStockItems = state.inventory.filter((i) => i.stock <= i.minStock);
  const totalInventoryValue = state.inventory.reduce(
    (sum, i) => sum + i.stock * i.unitCost,
    0
  );
  const activeMachines = state.machines.filter((m) => m.status === 'Em Operação').length;
  const avgYield =
    state.harvests.length > 0
      ? state.harvests.reduce((sum, h) => sum + h.yieldScHa, 0) / state.harvests.length
      : 0;

  return (
    <div className="space-y-8">
      {/* 4-Column KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 border border-neutral-200 bg-white rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-neutral-200">
        <div className="p-5">
          <p className="text-xs font-medium text-neutral-500">Área Mapeada Ativa</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tracking-tight text-neutral-900 font-mono tabular-nums">
              {formatNumberBR(totalHa, 1)}
            </span>
            <span className="text-sm text-neutral-500">ha</span>
          </div>
          <p className="mt-1.5 text-xs text-neutral-500 tabular-nums">
            {state.plots.length} talhões registrados · {state.applications.length} aplicações
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-neutral-500">Valor em Estoque</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tracking-tight text-neutral-900 font-mono tabular-nums">
              {formatCurrencyBRL(totalInventoryValue)}
            </span>
          </div>
          <p className="mt-1.5 text-xs flex items-center gap-1.5">
            {lowStockItems.length > 0 ? (
              <span className="text-amber-700 font-medium flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                {lowStockItems.length} {lowStockItems.length === 1 ? 'insumo em reposição' : 'insumos em reposição'}
              </span>
            ) : (
              <span className="text-emerald-700 font-medium flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                Níveis nominais de estoque
              </span>
            )}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-neutral-500">Maquinário em Campo</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tracking-tight text-neutral-900 font-mono tabular-nums">
              {activeMachines}/{state.machines.length}
            </span>
            <span className="text-sm text-neutral-500">em operação</span>
          </div>
          <p className="mt-1.5 text-xs text-neutral-500 tabular-nums">
            {state.machines.filter((m) => m.status === 'Manutenção').length} em oficina · frota monitorada
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-neutral-500">Produtividade Média Colhida</p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tracking-tight text-neutral-900 font-mono tabular-nums">
              {avgYield > 0 ? formatNumberBR(avgYield, 1) : '—'}
            </span>
            <span className="text-sm text-neutral-500">sc/ha</span>
          </div>
          <p className="mt-1.5 text-xs text-neutral-500 tabular-nums">
            {state.harvests.reduce((s, h) => s + h.totalBags, 0).toLocaleString('pt-BR')} sacas colhidas
          </p>
        </div>
      </section>

      {/* Integrated Farm Weather Forecast & Spraying Decision Card */}
      <WeatherForecastCard
        state={state}
        onNavigate={onNavigate}
        canPlanApplication={permissions.canLogApplications && canOpenMap}
      />

      {/* Recharts Analytics: Consumo de Insumos por Talhão & Disponibilidade Mensal de Diesel */}
      <OverviewCharts
        state={state}
        onSelectPlot={canOpenMap ? (plotId) => onNavigate('map', plotId) : undefined}
      />

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Interactive Map Preview + Low Stock Watch */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-neutral-900">
                  Mapa Geral dos Talhões
                </h2>
                <p className="text-xs text-neutral-500 mt-0.5">
                  {canOpenMap
                    ? 'Clique em uma área para visualizar ou registrar aplicação de insumos'
                    : 'Resumo visual dos talhões cadastrados na propriedade'}
                </p>
              </div>
              {canOpenMap && (
                <button
                  onClick={() => onNavigate('map')}
                  className="px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Abrir Editor de Mapas
                </button>
              )}
            </div>

            <div className="relative bg-neutral-100 aspect-[16/9] w-full overflow-hidden">
              <img
                src="/src/assets/images/farm_aerial_map_1795778580204.jpg"
                alt="Vista aérea ortomosaico da propriedade agrícola"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover opacity-75"
              />
              <svg
                viewBox="0 0 1000 560"
                className="relative z-10 w-full h-full select-none"
                role="img"
                aria-label="Mapa interativo dos talhões"
              >
                {state.plots.map((plot: FieldPlot) => {
                  const center = getPolygonCentroid(plot.polygon);
                  return (
                    <g
                      key={plot.id}
                      onClick={canOpenMap ? () => onNavigate('map', plot.id) : undefined}
                      className={canOpenMap ? 'cursor-pointer group' : 'group'}
                    >
                      <polygon
                        points={pointsToSvgString(plot.polygon)}
                        fill={CROP_FILL[plot.crop] || 'rgba(22, 163, 74, 0.25)'}
                        stroke={CROP_STROKE[plot.crop] || '#15803D'}
                        strokeWidth={2.5}
                        className="transition-opacity group-hover:opacity-90"
                      />
                      <rect
                        x={center.x - 42}
                        y={center.y - 18}
                        width={84}
                        height={34}
                        rx={6}
                        fill="rgba(255,255,255,0.92)"
                        stroke="rgba(17,24,39,0.16)"
                        strokeWidth={1}
                      />
                      <text
                        x={center.x}
                        y={center.y - 3}
                        textAnchor="middle"
                        className="fill-neutral-900 font-semibold text-[11px]"
                      >
                        {plot.code} · {plot.crop}
                      </text>
                      <text
                        x={center.x}
                        y={center.y + 11}
                        textAnchor="middle"
                        className="fill-neutral-600 font-mono text-[10px]"
                      >
                        {formatNumberBR(plot.areaHa, 1)} ha
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            <div className="px-5 py-3 border-t border-neutral-200 flex flex-wrap items-center justify-between gap-4 text-xs text-neutral-600">
              <div className="flex flex-wrap items-center gap-4">
                <span>Soja</span>
                <span aria-hidden="true">·</span>
                <span>Milho</span>
                <span aria-hidden="true">·</span>
                <span>Algodão</span>
              </div>
              <span className="font-mono tabular-nums text-neutral-500">
                {state.farmName} · {state.season}
              </span>
            </div>
          </div>

          {/* Alerts / Attention Table */}
          <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-neutral-900">
                  Insumos em Ponto de Reposição
                </h2>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Saldo monitorado em tempo real contra estoque mínimo operacional
                </p>
              </div>
              {canOpenInventory && (
                <button
                  onClick={() => onNavigate('inventory')}
                  className="text-xs font-medium text-neutral-700 hover:text-neutral-900 underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Ver estoque completo
                </button>
              )}
            </div>

            {lowStockItems.length === 0 ? (
              <div className="px-5 py-8 text-center text-sm text-neutral-500">
                Todos os insumos cadastrados estão acima do estoque mínimo configurado.
              </div>
            ) : (
              <div className="divide-y divide-neutral-200">
                {lowStockItems.map((item) => {
                  const pct = Math.min(100, Math.round((item.stock / Math.max(1, item.minStock)) * 100));
                  return (
                    <div
                      key={item.id}
                      className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-neutral-50 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-neutral-900 truncate">
                          {item.name}
                        </p>
                        <p className="text-xs text-neutral-500 mt-0.5">
                          {item.category} · {item.warehouse}
                        </p>
                      </div>
                      <div className="flex items-center gap-6 shrink-0">
                        <div className="text-right">
                          <p className="text-sm font-mono font-semibold text-amber-700 tabular-nums">
                            {formatNumberBR(item.stock, 0)} {item.unit}
                          </p>
                          <p className="text-xs text-neutral-500 font-mono tabular-nums">
                            Mín: {formatNumberBR(item.minStock, 0)} {item.unit} ({pct}%)
                          </p>
                        </div>
                        {permissions.canManageInventory && (
                          <button
                            onClick={() =>
                              onStartPurchase ? onStartPurchase(item.id) : onOpenQuickMovement()
                            }
                            className="px-3 py-1.5 text-xs font-medium text-neutral-800 border border-neutral-300 rounded-lg hover:bg-neutral-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Repor
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Real-Time Activity Stream + Active Fleet */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-neutral-900">
                  Movimentações Recentes
                </h2>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Sincronização automática de entradas, aplicações e abastecimentos
                </p>
              </div>
              {permissions.canUseQuickMovement && (
                <button
                  onClick={onOpenQuickMovement}
                  className="text-xs font-medium text-emerald-700 hover:text-emerald-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  + Lançar
                </button>
              )}
            </div>

            <div className="divide-y divide-neutral-200">
              {state.movements.slice(0, 6).map((mov) => {
                const isEntrada = mov.type === 'Entrada';
                return (
                  <div key={mov.id} className="px-5 py-3.5 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`mt-0.5 w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                          isEntrada
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-neutral-100 text-neutral-700'
                        }`}
                      >
                        {isEntrada ? (
                          <ArrowDownRight className="w-4 h-4" />
                        ) : (
                          <ArrowUpRight className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-neutral-900 truncate">
                          {mov.itemName}
                        </p>
                        <p className="text-xs text-neutral-500 mt-0.5 truncate">
                          {mov.type} · {mov.plotName || mov.machineName || mov.operator}
                        </p>
                        <p className="text-xs text-neutral-400 mt-0.5 font-mono tabular-nums">
                          {formatDateTimeBR(mov.timestamp)}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span
                        className={`text-sm font-mono font-semibold tabular-nums ${
                          isEntrada ? 'text-emerald-700' : 'text-neutral-900'
                        }`}
                      >
                        {isEntrada ? '+' : '-'}
                        {formatNumberBR(mov.quantity, 1)} {mov.unit}
                      </span>
                      <p className="text-xs text-neutral-500 font-mono tabular-nums mt-0.5">
                        {formatCurrencyBRL(mov.totalCost)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between gap-4">
              <h2 className="text-base font-semibold text-neutral-900">
                Alocação de Maquinário
              </h2>
              {canOpenMachinery && (
                <button
                  onClick={() => onNavigate('machinery')}
                  className="text-xs font-medium text-neutral-700 hover:text-neutral-900 underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Gerenciar frota
                </button>
              )}
            </div>
            <div className="divide-y divide-neutral-200">
              {state.machines.map((mac) => (
                <div key={mac.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-neutral-100 flex items-center justify-center text-neutral-600 shrink-0">
                      <Tractor className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-neutral-900 truncate">
                        {mac.name}
                      </p>
                      <p className="text-xs text-neutral-500 flex items-center gap-1 mt-0.5 truncate">
                        <MapPin className="w-3 h-3 shrink-0" />
                        {mac.assignedPlotName || 'Pátio Central'} · {mac.operator}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span
                      className={`text-xs font-medium ${
                        mac.status === 'Em Operação'
                          ? 'text-emerald-700'
                          : mac.status === 'Manutenção'
                          ? 'text-red-700'
                          : 'text-neutral-600'
                      }`}
                    >
                      {mac.status}
                    </span>
                    <p className="text-xs font-mono text-neutral-500 tabular-nums mt-0.5">
                      {formatNumberBR(mac.hourMeter, 1)} h
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
