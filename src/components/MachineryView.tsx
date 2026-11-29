import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Fuel,
  MapPin,
  Plus,
  Tractor,
  Wrench,
  X,
} from 'lucide-react';
import type {
  FarmState,
  Machine,
  MachineStatus,
  MachineType,
} from '../types/agro';
import { formatNumberBR } from '../utils/geometry';
import { PreventiveMaintenanceAlerts } from './PreventiveMaintenanceAlerts';
import { authorizedFetch } from '../firebase';
import type { FarmPermissions } from '../utils/permissions';

interface MachineryViewProps {
  state: FarmState;
  permissions: FarmPermissions;
  onNotify: (msg: string, isError?: boolean) => void;
}

export const MachineryView: React.FC<MachineryViewProps> = ({ state, permissions, onNotify }) => {
  const { canCreateMachinery, canOperateMachinery } = permissions;
  const [filterStatus, setFilterStatus] = useState<'Todas' | MachineStatus>('Todas');
  const [logModalMachine, setLogModalMachine] = useState<Machine | null>(null);
  const [hoursWorked, setHoursWorked] = useState('4.5');
  const [fuelLiters, setFuelLiters] = useState('');
  const [plotId, setPlotId] = useState('');
  const [operator, setOperator] = useState('');
  const [nextStatus, setNextStatus] = useState<MachineStatus>('Em Operação');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [showNewModal, setShowNewModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newBrand, setNewBrand] = useState('');
  const [newType, setNewType] = useState<MachineType>('Trator');
  const [newHours, setNewHours] = useState('0');
  const [newNextService, setNewNextService] = useState('500');
  const [newFuelRate, setNewFuelRate] = useState('32');
  const [newOperator, setNewOperator] = useState('');

  const dieselItem = state.inventory.find((i) => i.category === 'Combustível');

  const filteredMachines = state.machines.filter(
    (m) => filterStatus === 'Todas' || m.status === filterStatus
  );

  const openLogModal = (mac: Machine) => {
    setLogModalMachine(mac);
    setHoursWorked('4.0');
    const estimatedFuel = mac.fuelRateLh > 0 ? Math.round(mac.fuelRateLh * 4) : 0;
    setFuelLiters(estimatedFuel > 0 ? String(estimatedFuel) : '');
    setPlotId(mac.assignedPlotId || state.plots[0]?.id || '');
    setOperator(mac.operator);
    setNextStatus('Em Operação');
  };

  const handleLogSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!logModalMachine) return;
    setIsSubmitting(true);
    try {
      const res = await authorizedFetch(`/api/machines/${logModalMachine.id}/log`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hoursWorked: Number(hoursWorked || 0),
          fuelLiters: Number(fuelLiters || 0),
          plotId: plotId || undefined,
          operator,
          status: nextStatus,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Erro ao registrar apontamento.', true);
        return;
      }
      onNotify(`Apontamento salvo para ${logModalMachine.name}.`);
      setLogModalMachine(null);
    } catch {
      onNotify('Falha ao conectar com servidor.', true);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleStatus = async (mac: Machine, status: MachineStatus) => {
    try {
      const res = await authorizedFetch(`/api/machines/${mac.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        onNotify('Erro ao atualizar status do equipamento.', true);
        return;
      }
      onNotify(`${mac.name} atualizado para "${status}".`);
    } catch {
      onNotify('Erro de rede ao alterar status.', true);
    }
  };

  const handleCreateMachine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setIsSubmitting(true);
    try {
      const res = await authorizedFetch('/api/machines', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newName,
          brandModel: newBrand || newName,
          type: newType,
          hourMeter: Number(newHours || 0),
          nextServiceHours: Number(newNextService || 500),
          fuelRateLh: Number(newFuelRate || 0),
          operator: newOperator || 'Operador Padrão',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Erro ao cadastrar equipamento.', true);
        return;
      }
      onNotify(`Equipamento "${data.name}" cadastrado na frota.`);
      setShowNewModal(false);
      setNewName('');
      setNewBrand('');
      setNewOperator('');
    } catch {
      onNotify('Erro ao cadastrar máquina.', true);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-neutral-200/70 rounded-lg self-start">
          {(['Todas', 'Em Operação', 'Disponível', 'Manutenção'] as const).map((st) => (
            <button
              key={st}
              onClick={() => setFilterStatus(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filterStatus === st
                  ? 'bg-white text-neutral-900 shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-4">
          {dieselItem && (
            <span className="text-xs text-neutral-600 font-mono tabular-nums">
              Tanque Diesel S10: <strong className="text-neutral-900">{formatNumberBR(dieselItem.stock, 0)} L</strong>
            </span>
          )}
          {canCreateMachinery && (
            <button
              onClick={() => setShowNewModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Cadastrar Máquina
            </button>
          )}
        </div>
      </div>

      {/* Preventive Maintenance Alerts */}
      <PreventiveMaintenanceAlerts
        machines={state.machines}
        canCompleteService={canOperateMachinery}
        onNotify={onNotify}
      />

      {/* Fleet Table */}
      <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50/70 text-xs font-medium text-neutral-500">
                <th className="py-3 px-4">Frota / Equipamento</th>
                <th className="py-3 px-4">Tipo · Operador</th>
                <th className="py-3 px-4">Talhão Alocado</th>
                <th className="py-3 px-4 text-right">Horímetro</th>
                <th className="py-3 px-4 text-right">Próx. Revisão</th>
                <th className="py-3 px-4 text-right">Consumo Médio</th>
                <th className="py-3 px-4">Situação</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 text-sm">
              {filteredMachines.map((mac) => {
                const hoursToService = Math.max(0, mac.nextServiceHours - mac.hourMeter);
                const serviceUrgent = hoursToService <= 50;
                return (
                  <tr key={mac.id} className="hover:bg-neutral-50/80 transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-neutral-100 text-neutral-700 flex items-center justify-center shrink-0">
                          <Tractor className="w-4 h-4" />
                        </div>
                        <div>
                          <p className="font-medium text-neutral-900">
                            {mac.code} · {mac.name}
                          </p>
                          <p className="text-xs text-neutral-500">{mac.brandModel}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-neutral-600">
                      {mac.type} · {mac.operator}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-neutral-700">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                        {mac.assignedPlotName || 'Pátio Central'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-semibold text-neutral-900 tabular-nums">
                      {formatNumberBR(mac.hourMeter, 1)} h
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                      <span className={serviceUrgent ? 'text-amber-700 font-medium' : 'text-neutral-600'}>
                        {formatNumberBR(mac.nextServiceHours, 0)} h
                      </span>
                      <p className="text-[11px] text-neutral-400">
                        faltam {formatNumberBR(hoursToService, 1)} h
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-neutral-600 tabular-nums">
                      {mac.fuelRateLh > 0 ? `${formatNumberBR(mac.fuelRateLh, 1)} L/h` : 'Implemento'}
                    </td>
                    <td className="py-3.5 px-4">
                      {mac.status === 'Em Operação' ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          Em Operação
                        </span>
                      ) : mac.status === 'Manutenção' ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700">
                          <Wrench className="w-3.5 h-3.5 shrink-0" />
                          Manutenção
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-600">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          Disponível
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      {canOperateMachinery ? (
                        <div className="inline-flex items-center gap-2">
                          <button
                            onClick={() => openLogModal(mac)}
                            className="px-2.5 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Apontar Horas
                          </button>
                          {mac.status === 'Manutenção' ? (
                            <button
                              onClick={() => handleToggleStatus(mac, 'Disponível')}
                              className="px-2.5 py-1 text-xs font-medium text-neutral-700 border border-neutral-200 hover:bg-neutral-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              Liberar
                            </button>
                          ) : (
                            <button
                              onClick={() => handleToggleStatus(mac, 'Manutenção')}
                              className="px-2.5 py-1 text-xs font-medium text-neutral-700 border border-neutral-200 hover:bg-neutral-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              Oficina
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-neutral-400">Somente leitura</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Log Hours & Fuel Modal */}
      {logModalMachine && (
        <div className="fixed inset-0 z-50 bg-neutral-950/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-neutral-200 rounded-xl w-full max-w-md overflow-hidden shadow-lg">
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-neutral-900">
                  Apontamento de Operação e Abastecimento
                </h3>
                <p className="text-xs text-neutral-500 mt-0.5">
                  {logModalMachine.code} · {logModalMachine.name} ({formatNumberBR(logModalMachine.hourMeter, 1)} h)
                </p>
              </div>
              <button
                onClick={() => setLogModalMachine(null)}
                className="p-1.5 text-neutral-400 hover:text-neutral-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleLogSubmit} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Horas Trabalhadas
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    required
                    value={hoursWorked}
                    onChange={(e) => setHoursWorked(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Diesel Abastecido (L)
                  </label>
                  <div className="relative">
                    <Fuel className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="number"
                      step="1"
                      min="0"
                      value={fuelLiters}
                      onChange={(e) => setFuelLiters(e.target.value)}
                      placeholder="0"
                      className="w-full pl-8 pr-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                  Talhão de Operação
                </label>
                <select
                  value={plotId}
                  onChange={(e) => setPlotId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                >
                  <option value="">Sem talhão específico</option>
                  {state.plots.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Operador
                  </label>
                  <input
                    type="text"
                    value={operator}
                    onChange={(e) => setOperator(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Status Após Turno
                  </label>
                  <select
                    value={nextStatus}
                    onChange={(e) => setNextStatus(e.target.value as MachineStatus)}
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  >
                    <option value="Em Operação">Em Operação</option>
                    <option value="Disponível">Disponível</option>
                    <option value="Manutenção">Manutenção</option>
                  </select>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setLogModalMachine(null)}
                  className="px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-100 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {isSubmitting ? 'Registrando...' : 'Salvar Apontamento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* New Machine Modal */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 bg-neutral-950/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-neutral-200 rounded-xl w-full max-w-md overflow-hidden shadow-lg">
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-neutral-900">
                Cadastrar Maquinário na Frota
              </h3>
              <button
                onClick={() => setShowNewModal(false)}
                className="p-1.5 text-neutral-400 hover:text-neutral-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateMachine} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                  Identificação / Nome
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ex.: Trator Valtra BH 194"
                  className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Tipo
                  </label>
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as MachineType)}
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  >
                    <option value="Trator">Trator</option>
                    <option value="Pulverizador">Pulverizador</option>
                    <option value="Colhedora">Colhedora</option>
                    <option value="Plantadeira">Plantadeira</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Operador Titular
                  </label>
                  <input
                    type="text"
                    value={newOperator}
                    onChange={(e) => setNewOperator(e.target.value)}
                    placeholder="Nome do operador"
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Horímetro (h)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={newHours}
                    onChange={(e) => setNewHours(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Próx. Revisão
                  </label>
                  <input
                    type="number"
                    step="10"
                    value={newNextService}
                    onChange={(e) => setNewNextService(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Consumo (L/h)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={newFuelRate}
                    onChange={(e) => setNewFuelRate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-100 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {isSubmitting ? 'Salvando...' : 'Cadastrar Máquina'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
