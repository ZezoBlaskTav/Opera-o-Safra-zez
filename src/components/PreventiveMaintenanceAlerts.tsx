import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Wrench,
  X,
} from 'lucide-react';
import type { Machine, MachineType } from '../types/agro';
import { formatNumberBR } from '../utils/geometry';
import { authorizedFetch } from '../firebase';

interface PreventiveMaintenanceAlertsProps {
  machines: Machine[];
  canCompleteService?: boolean;
  onNotify: (msg: string, isError?: boolean) => void;
}

const SERVICE_CHECKLIST: Record<MachineType, string> = {
  Trator: 'Troca de óleo motor, filtros hidráulicos e reaperto de rodado',
  Pulverizador: 'Calibração de bicos, filtros de linha e revisão de barra',
  Colhedora: 'Inspeção de correias, côncavo, rotor e sistema de limpeza',
  Plantadeira: 'Lubrificação de linhas, dosadores de semente e discos de corte',
};

type AlertSeverity = 'overdue' | 'immediate' | 'upcoming' | 'nominal';

interface MachineAlert {
  machine: Machine;
  hoursRemaining: number;
  cycleProgressPct: number;
  severity: AlertSeverity;
  severityLabel: string;
}

export const PreventiveMaintenanceAlerts: React.FC<PreventiveMaintenanceAlertsProps> = ({
  machines,
  canCompleteService = true,
  onNotify,
}) => {
  const [thresholdHours, setThresholdHours] = useState<number>(150);
  const [showAll, setShowAll] = useState<boolean>(false);

  const [serviceModalMachine, setServiceModalMachine] = useState<Machine | null>(null);
  const [intervalHours, setIntervalHours] = useState<string>('250');
  const [releaseToAvailable, setReleaseToAvailable] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const alerts = useMemo<MachineAlert[]>(() => {
    const cycleSpan = 250; // standard preventive cycle reference
    return machines
      .map((machine) => {
        const hoursRemaining = Math.round((machine.nextServiceHours - machine.hourMeter) * 10) / 10;
        const usedInCycle = Math.max(0, cycleSpan - Math.max(0, hoursRemaining));
        const cycleProgressPct = Math.min(100, Math.max(8, Math.round((usedInCycle / cycleSpan) * 100)));

        let severity: AlertSeverity = 'nominal';
        let severityLabel = 'Em Dia';

        if (hoursRemaining <= 0) {
          severity = 'overdue';
          severityLabel = 'Revisão Vencida';
        } else if (hoursRemaining <= 25) {
          severity = 'immediate';
          severityLabel = 'Revisão Imediata';
        } else if (hoursRemaining <= thresholdHours) {
          severity = 'upcoming';
          severityLabel = 'Programar Revisão';
        }

        return {
          machine,
          hoursRemaining,
          cycleProgressPct,
          severity,
          severityLabel,
        };
      })
      .sort((a, b) => a.hoursRemaining - b.hoursRemaining);
  }, [machines, thresholdHours]);

  const activeAlerts = useMemo(
    () => alerts.filter((a) => a.severity !== 'nominal' || a.machine.status === 'Manutenção'),
    [alerts]
  );

  const visibleAlerts = showAll ? alerts : activeAlerts;

  const openServiceModal = (machine: Machine) => {
    setServiceModalMachine(machine);
    setIntervalHours('250');
    setReleaseToAvailable(true);
  };

  const handleCompleteService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serviceModalMachine) return;
    setIsSubmitting(true);
    try {
      const res = await authorizedFetch(`/api/machines/${serviceModalMachine.id}/service`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          intervalHours: Number(intervalHours || 250),
          releaseToAvailable,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Erro ao registrar revisão.', true);
        return;
      }
      onNotify(
        `Revisão preventiva concluída para ${data.name}. Próxima revisão em ${formatNumberBR(data.nextServiceHours, 0)} h.`
      );
      setServiceModalMachine(null);
    } catch {
      onNotify('Falha de rede ao salvar revisão preventiva.', true);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
      {/* Header & Threshold Controls */}
      <div className="px-5 py-4 border-b border-neutral-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-neutral-900 flex items-center gap-2">
            <Wrench className="w-4 h-4 text-amber-700 shrink-0" />
            Alertas de Manutenção Preventiva por Horímetro
          </h2>
          <p className="text-xs text-neutral-500 mt-0.5 tabular-nums">
            {activeAlerts.length === 0
              ? 'Nenhuma máquina dentro da janela de revisão preventiva.'
              : `${activeAlerts.length} ${
                  activeAlerts.length === 1 ? 'máquina requer atenção' : 'máquinas requerem atenção'
                } dentro da janela de ${thresholdHours} h`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-lg">
            <span className="text-[11px] text-neutral-500 px-2 whitespace-nowrap">
              Janela:
            </span>
            {[50, 100, 150, 250].map((hrs) => (
              <button
                key={hrs}
                onClick={() => setThresholdHours(hrs)}
                className={`px-2.5 py-1 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  thresholdHours === hrs
                    ? 'bg-white text-neutral-900 shadow-xs'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                {hrs}h
              </button>
            ))}
          </div>

          <button
            onClick={() => setShowAll((v) => !v)}
            className="px-3 py-1.5 text-xs font-medium text-neutral-700 border border-neutral-200 hover:bg-neutral-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showAll ? 'Somente Alertas' : `Ver Todas (${alerts.length})`}
          </button>
        </div>
      </div>

      {/* Alert Rows */}
      {visibleAlerts.length === 0 ? (
        <div className="px-5 py-8 text-center">
          <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto mb-2" />
          <p className="text-sm font-medium text-neutral-900">
            Frota em dia para a janela de {thresholdHours} h
          </p>
          <p className="text-xs text-neutral-500 mt-1">
            Amplie a janela de alerta ou clique em "Ver Todas" para inspecionar todos os horímetros.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-neutral-200">
          {visibleAlerts.map(({ machine, hoursRemaining, cycleProgressPct, severity, severityLabel }) => {
            const isCritical = severity === 'overdue' || severity === 'immediate';
            const isUpcoming = severity === 'upcoming';

            return (
              <div
                key={machine.id}
                className="px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-neutral-50/70 transition-colors"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                        isCritical
                          ? 'text-red-700'
                          : isUpcoming
                          ? 'text-amber-700'
                          : 'text-emerald-700'
                      }`}
                    >
                      {isCritical ? (
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      ) : isUpcoming ? (
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      )}
                      {severityLabel}
                    </span>
                    <span className="text-neutral-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-sm font-semibold text-neutral-900">
                      {machine.code} · {machine.name}
                    </span>
                    <span className="text-xs text-neutral-500">
                      {machine.type} · {machine.operator}
                    </span>
                  </div>

                  <p className="text-xs text-neutral-600">
                    Plano preventivo: {SERVICE_CHECKLIST[machine.type]}
                  </p>
                </div>

                {/* Accumulated Hours Progress & Action */}
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-5 shrink-0">
                  <div className="w-44">
                    <div className="flex items-center justify-between text-xs font-mono tabular-nums mb-1">
                      <span className="text-neutral-700 font-medium">
                        {formatNumberBR(machine.hourMeter, 1)} h
                      </span>
                      <span className="text-neutral-500">
                        Meta {formatNumberBR(machine.nextServiceHours, 0)} h
                      </span>
                    </div>
                    <div className="h-2 bg-neutral-100 rounded-sm overflow-hidden">
                      <div
                        className={`h-full rounded-sm transition-all duration-300 ${
                          isCritical
                            ? 'bg-red-600'
                            : isUpcoming
                            ? 'bg-amber-500'
                            : 'bg-emerald-600'
                        }`}
                        style={{ width: `${cycleProgressPct}%` }}
                      />
                    </div>
                    <p
                      className={`text-[11px] font-mono tabular-nums mt-1 ${
                        isCritical
                          ? 'text-red-700 font-medium'
                          : isUpcoming
                          ? 'text-amber-700'
                          : 'text-neutral-500'
                      }`}
                    >
                      {hoursRemaining <= 0
                        ? `Excedido em ${formatNumberBR(Math.abs(hoursRemaining), 1)} h`
                        : `Restam ${formatNumberBR(hoursRemaining, 1)} h`}
                    </p>
                  </div>

                  {canCompleteService && (
                    <button
                      onClick={() => openServiceModal(machine)}
                      className="px-3 py-1.5 text-xs font-medium text-neutral-800 bg-white border border-neutral-300 hover:bg-neutral-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Concluir Revisão
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Complete Preventive Maintenance Modal */}
      {serviceModalMachine && (
        <div className="fixed inset-0 z-50 bg-neutral-950/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-neutral-200 rounded-xl w-full max-w-md overflow-hidden shadow-lg">
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-neutral-900">
                  Registrar Manutenção Preventiva
                </h3>
                <p className="text-xs text-neutral-500 mt-0.5">
                  {serviceModalMachine.code} · {serviceModalMachine.name} ({formatNumberBR(serviceModalMachine.hourMeter, 1)} h atuais)
                </p>
              </div>
              <button
                onClick={() => setServiceModalMachine(null)}
                className="p-1.5 text-neutral-400 hover:text-neutral-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCompleteService} className="p-5 space-y-4">
              <div className="p-3 rounded-lg bg-neutral-50 border border-neutral-200 text-xs text-neutral-700">
                <p className="font-medium text-neutral-900 mb-1">Itens recomendados ({serviceModalMachine.type})</p>
                <p>{SERVICE_CHECKLIST[serviceModalMachine.type]}</p>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                  Intervalo até a próxima revisão (horas)
                </label>
                <div className="grid grid-cols-3 gap-2 mb-2">
                  {['250', '500', '1000'].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setIntervalHours(val)}
                      className={`py-1.5 text-xs font-mono font-medium rounded-lg border transition-colors cursor-pointer ${
                        intervalHours === val
                          ? 'bg-neutral-900 text-white border-neutral-900'
                          : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-50'
                      }`}
                    >
                      +{val} h
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min="50"
                  step="10"
                  required
                  value={intervalHours}
                  onChange={(e) => setIntervalHours(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                />
                <p className="text-[11px] text-neutral-500 font-mono tabular-nums mt-1.5">
                  Nova meta de revisão: {formatNumberBR(serviceModalMachine.hourMeter + Number(intervalHours || 0), 1)} h
                </p>
              </div>

              {serviceModalMachine.status === 'Manutenção' && (
                <label className="flex items-center gap-2 text-xs text-neutral-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={releaseToAvailable}
                    onChange={(e) => setReleaseToAvailable(e.target.checked)}
                    className="rounded border-neutral-300 text-emerald-700"
                  />
                  Liberar equipamento da oficina para status "Disponível"
                </label>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setServiceModalMachine(null)}
                  className="px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-100 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {isSubmitting ? 'Salvando...' : 'Confirmar Revisão'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};
