import React, { useMemo, useState } from 'react';
import { BarChart3, Plus, X } from 'lucide-react';
import type { FarmState } from '../types/agro';
import {
  formatCurrencyBRL,
  formatDateTimeBR,
  formatNumberBR,
} from '../utils/geometry';
import { authorizedFetch } from '../firebase';
import type { FarmPermissions } from '../utils/permissions';

interface ProductivityViewProps {
  state: FarmState;
  permissions: FarmPermissions;
  onNotify: (msg: string, isError?: boolean) => void;
}

export const ProductivityView: React.FC<ProductivityViewProps> = ({
  state,
  permissions,
  onNotify,
}) => {
  const [showHarvestModal, setShowHarvestModal] = useState(false);
  const [plotId, setPlotId] = useState(state.plots[0]?.id || '');
  const [harvestedHa, setHarvestedHa] = useState(
    String(state.plots[0]?.areaHa || 50)
  );
  const [totalBags, setTotalBags] = useState('3800');
  const [moisturePct, setMoisturePct] = useState('14.0');
  const [silo, setSilo] = useState('Silo Graneleiro 01');
  const [markPlotHarvested, setMarkPlotHarvested] = useState(true);
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const plotStats = useMemo(() => {
    return state.plots.map((plot) => {
      const plotHarvests = state.harvests.filter((h) => h.plotId === plot.id);
      const totalHarvestedHa = plotHarvests.reduce((s, h) => s + h.harvestedHa, 0);
      const totalPlotBags = plotHarvests.reduce((s, h) => s + h.totalBags, 0);
      const actualYield = totalHarvestedHa > 0 ? totalPlotBags / totalHarvestedHa : 0;

      const inputCost = state.movements
        .filter((m) => m.plotId === plot.id && m.type !== 'Entrada')
        .reduce((s, m) => s + m.totalCost, 0);
      const costPerHa = plot.areaHa > 0 ? inputCost / plot.areaHa : 0;

      return {
        plot,
        actualYield: Math.round(actualYield * 10) / 10,
        targetYield: plot.targetYieldScHa,
        totalPlotBags,
        inputCost,
        costPerHa,
      };
    });
  }, [state.plots, state.harvests, state.movements]);

  const maxYieldScale = useMemo(() => {
    const vals = plotStats.flatMap((s) => [s.actualYield, s.targetYield]);
    return Math.max(100, ...vals) * 1.15;
  }, [plotStats]);

  const totalBagsAll = state.harvests.reduce((s, h) => s + h.totalBags, 0);
  const totalTonsAll = (totalBagsAll * 60) / 1000;
  const totalInputSpend = state.movements
    .filter((m) => m.type === 'Aplicação' || m.type === 'Abastecimento')
    .reduce((s, m) => s + m.totalCost, 0);

  const handleOpenModal = () => {
    const defaultPlot = state.plots[0];
    if (defaultPlot) {
      setPlotId(defaultPlot.id);
      setHarvestedHa(String(defaultPlot.areaHa));
    }
    setShowHarvestModal(true);
  };

  const handleCreateHarvest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!plotId) return;
    setIsSubmitting(true);
    try {
      const res = await authorizedFetch('/api/harvests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plotId,
          harvestedHa: Number(harvestedHa),
          totalBags: Number(totalBags),
          moisturePct: Number(moisturePct),
          silo,
          markPlotHarvested,
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Erro ao registrar colheita.', true);
        return;
      }
      onNotify(
        `Colheita registrada: ${formatNumberBR(data.yieldScHa, 1)} sc/ha em ${data.plotName}.`
      );
      setShowHarvestModal(false);
      setNotes('');
    } catch {
      onNotify('Falha de conexão ao salvar colheita.', true);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 border border-neutral-200 bg-white rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-neutral-200">
        <div className="p-5">
          <p className="text-xs font-medium text-neutral-500">Produção Total Registrada</p>
          <p className="text-2xl font-semibold text-neutral-900 font-mono tabular-nums mt-2">
            {totalBagsAll.toLocaleString('pt-BR')} <span className="text-sm font-sans font-normal text-neutral-500">sacas</span>
          </p>
          <p className="text-xs text-neutral-500 font-mono tabular-nums mt-1">
            {formatNumberBR(totalTonsAll, 1)} toneladas (60 kg/sc)
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-neutral-500">Custo Acumulado Aplicado</p>
          <p className="text-2xl font-semibold text-neutral-900 font-mono tabular-nums mt-2">
            {formatCurrencyBRL(totalInputSpend)}
          </p>
          <p className="text-xs text-neutral-500 mt-1">
            Insumos aplicados e combustível em campo
          </p>
        </div>

        <div className="p-5 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-neutral-500">Apontamento de Campo</p>
            <p className="text-sm font-medium text-neutral-800 mt-2">
              {state.harvests.length} romaneios de colheita
            </p>
          </div>
          {permissions.canLogHarvest && (
            <button
              onClick={handleOpenModal}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Registrar Colheita
            </button>
          )}
        </div>
      </div>

      {/* Comparative Yield SVG Chart + Cost per Ha */}
      <div className="bg-white border border-neutral-200 rounded-xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-neutral-200">
          <div>
            <h2 className="text-base font-semibold text-neutral-900 flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-emerald-700" />
              Produtividade Colhida vs Meta por Talhão (sc/ha)
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5">
              Comparativo direto entre expectativa agronômica e volume entregue no silo
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-neutral-600">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
              Colhido (sc/ha)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-neutral-300 inline-block" />
              Meta Safra (sc/ha)
            </span>
          </div>
        </div>

        <div className="mt-5 overflow-x-auto">
          <div className="min-w-[600px]">
            <div className="space-y-4">
              {plotStats.map(({ plot, actualYield, targetYield, costPerHa }) => {
                const targetW = Math.min(100, (targetYield / maxYieldScale) * 100);
                const actualW = Math.min(100, (actualYield / maxYieldScale) * 100);
                return (
                  <div key={plot.id} className="grid grid-cols-12 items-center gap-4">
                    <div className="col-span-3 min-w-0">
                      <p className="text-sm font-medium text-neutral-900 truncate">
                        {plot.code} · {plot.crop}
                      </p>
                      <p className="text-xs text-neutral-500 truncate">
                        {formatNumberBR(plot.areaHa, 1)} ha · {formatCurrencyBRL(costPerHa)}/ha
                      </p>
                    </div>
                    <div className="col-span-7 space-y-1.5">
                      <div className="h-3 bg-neutral-100 rounded-sm overflow-hidden">
                        <div
                          className="h-full bg-emerald-600 rounded-sm transition-all duration-300"
                          style={{ width: `${actualW}%` }}
                        />
                      </div>
                      <div className="h-2 bg-neutral-100 rounded-sm overflow-hidden">
                        <div
                          className="h-full bg-neutral-300 rounded-sm"
                          style={{ width: `${targetW}%` }}
                        />
                      </div>
                    </div>
                    <div className="col-span-2 text-right font-mono tabular-nums">
                      <p className="text-sm font-semibold text-neutral-900">
                        {actualYield > 0 ? `${formatNumberBR(actualYield, 1)}` : '—'}{' '}
                        <span className="text-xs font-normal text-neutral-500">sc/ha</span>
                      </p>
                      <p className="text-[11px] text-neutral-500">
                        Meta: {targetYield} sc/ha
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Harvest Records Table */}
      <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-neutral-200">
          <h3 className="text-base font-semibold text-neutral-900">
            Romaneios e Registros de Colheita
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50/70 text-xs font-medium text-neutral-500">
                <th className="py-3 px-4">Data</th>
                <th className="py-3 px-4">Talhão · Cultura</th>
                <th className="py-3 px-4">Armazenagem</th>
                <th className="py-3 px-4 text-right">Área Colhida</th>
                <th className="py-3 px-4 text-right">Volume (Sacas)</th>
                <th className="py-3 px-4 text-right">Umidade</th>
                <th className="py-3 px-4 text-right">Produtividade</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 text-sm">
              {state.harvests.map((h) => (
                <tr key={h.id} className="hover:bg-neutral-50/80 transition-colors">
                  <td className="py-3 px-4 font-mono text-xs text-neutral-500 tabular-nums whitespace-nowrap">
                    {formatDateTimeBR(h.date)}
                  </td>
                  <td className="py-3 px-4">
                    <p className="font-medium text-neutral-900">{h.plotName}</p>
                    <p className="text-xs text-neutral-500">
                      {h.crop} {h.notes ? `· ${h.notes}` : ''}
                    </p>
                  </td>
                  <td className="py-3 px-4 text-xs text-neutral-600">{h.silo}</td>
                  <td className="py-3 px-4 text-right font-mono text-neutral-700 tabular-nums">
                    {formatNumberBR(h.harvestedHa, 1)} ha
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-medium text-neutral-900 tabular-nums">
                    {h.totalBags.toLocaleString('pt-BR')} sc
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-neutral-600 tabular-nums">
                    {formatNumberBR(h.moisturePct, 1)}%
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                    {formatNumberBR(h.yieldScHa, 1)} sc/ha
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Register Harvest Modal */}
      {showHarvestModal && (
        <div className="fixed inset-0 z-50 bg-neutral-950/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-neutral-200 rounded-xl w-full max-w-md overflow-hidden shadow-lg">
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-neutral-900">
                Registrar Colheita de Talhão
              </h3>
              <button
                onClick={() => setShowHarvestModal(false)}
                className="p-1.5 text-neutral-400 hover:text-neutral-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateHarvest} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                  Talhão Colhido
                </label>
                <select
                  value={plotId}
                  onChange={(e) => {
                    setPlotId(e.target.value);
                    const p = state.plots.find((x) => x.id === e.target.value);
                    if (p) setHarvestedHa(String(p.areaHa));
                  }}
                  className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                >
                  {state.plots.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name} ({p.crop} · {p.areaHa} ha)
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Área (ha)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    required
                    value={harvestedHa}
                    onChange={(e) => setHarvestedHa(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Sacas (60kg)
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="1"
                    required
                    value={totalBags}
                    onChange={(e) => setTotalBags(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Umidade (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="8"
                    max="35"
                    value={moisturePct}
                    onChange={(e) => setMoisturePct(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                  Silo / Destino
                </label>
                <input
                  type="text"
                  value={silo}
                  onChange={(e) => setSilo(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                  Observações
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ex.: Qualidade de grãos e peso hectolitro"
                  className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-neutral-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={markPlotHarvested}
                  onChange={(e) => setMarkPlotHarvested(e.target.checked)}
                  className="rounded border-neutral-300 text-emerald-700"
                />
                Marcar talhão como "Colhido" no mapa
              </label>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowHarvestModal(false)}
                  className="px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-100 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                >
                  {isSubmitting ? 'Registrando...' : 'Salvar Colheita'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
