import React, { useMemo, useState } from 'react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  Check,
  Clock,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  XCircle,
} from 'lucide-react';
import {
  MANAGER_EMAIL,
  OperationType,
  auth,
  db,
  handleFirestoreError,
  isManagerEmail,
} from '../firebase';
import type { AccessRequest, AccessStatus, UserFarmRole } from '../types/agro';
import { ROLE_CAPABILITY_SUMMARIES } from '../utils/permissions';

interface AccessControlViewProps {
  requests: AccessRequest[];
  onNotify: (msg: string, isError?: boolean) => void;
}

const ASSIGNABLE_ROLES: UserFarmRole[] = [
  'Engenheiro Agrônomo',
  'Operador de Máquinas',
  'Almoxarife',
  'Consultor',
  'Gestor',
];

export const AccessControlView: React.FC<AccessControlViewProps> = ({
  requests,
  onNotify,
}) => {
  const [filterStatus, setFilterStatus] = useState<'all' | AccessStatus>('all');
  const [search, setSearch] = useState('');
  const [roleDrafts, setRoleDrafts] = useState<Record<string, UserFarmRole>>({});
  const [rejectTarget, setRejectTarget] = useState<AccessRequest | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [busyUid, setBusyUid] = useState<string | null>(null);

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const r of requests) {
      if (r.status === 'pending') pending++;
      else if (r.status === 'approved') approved++;
      else if (r.status === 'rejected') rejected++;
    }
    return { pending, approved, rejected };
  }, [requests]);

  const filteredRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    const orderWeight: Record<AccessStatus, number> = {
      pending: 0,
      approved: 1,
      rejected: 2,
    };
    return [...requests]
      .filter((r) => (filterStatus === 'all' ? true : r.status === filterStatus))
      .filter(
        (r) =>
          !q ||
          r.fullName.toLowerCase().includes(q) ||
          r.email.toLowerCase().includes(q) ||
          r.requestedRole.toLowerCase().includes(q)
      )
      .sort((a, b) => orderWeight[a.status] - orderWeight[b.status]);
  }, [requests, filterStatus, search]);

  const handleApprove = async (reqItem: AccessRequest) => {
    const gestorEmail = auth.currentUser?.email || MANAGER_EMAIL;
    const assignedRole =
      roleDrafts[reqItem.uid] ||
      (reqItem.approvedRole !== 'Pendente' ? reqItem.approvedRole : reqItem.requestedRole);

    try {
      setBusyUid(reqItem.uid);
      const path = `accessRequests/${reqItem.uid}`;
      await updateDoc(doc(db, 'accessRequests', reqItem.uid), {
        status: 'approved',
        approvedRole: assignedRole,
        rejectionReason: '',
        reviewedBy: gestorEmail,
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch((err) => handleFirestoreError(err, OperationType.UPDATE, path));
      onNotify(`Acesso liberado para ${reqItem.fullName} (${assignedRole}).`);
    } catch {
      onNotify('Não foi possível aprovar este acesso.', true);
    } finally {
      setBusyUid(null);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    const gestorEmail = auth.currentUser?.email || MANAGER_EMAIL;

    try {
      setBusyUid(rejectTarget.uid);
      const path = `accessRequests/${rejectTarget.uid}`;
      await updateDoc(doc(db, 'accessRequests', rejectTarget.uid), {
        status: 'rejected',
        approvedRole: 'Pendente',
        rejectionReason: rejectReason.trim().slice(0, 300),
        reviewedBy: gestorEmail,
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch((err) => handleFirestoreError(err, OperationType.UPDATE, path));
      onNotify(`Acesso recusado/revogado para ${rejectTarget.fullName}.`);
      setRejectTarget(null);
      setRejectReason('');
    } catch {
      onNotify('Não foi possível recusar este acesso.', true);
    } finally {
      setBusyUid(null);
    }
  };

  const handleDelete = async (reqItem: AccessRequest) => {
    try {
      setBusyUid(reqItem.uid);
      const path = `accessRequests/${reqItem.uid}`;
      await deleteDoc(doc(db, 'accessRequests', reqItem.uid)).catch((err) =>
        handleFirestoreError(err, OperationType.DELETE, path)
      );
      onNotify(`Registro de ${reqItem.fullName} removido.`);
    } catch {
      onNotify('Não foi possível remover o registro.', true);
    } finally {
      setBusyUid(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* 3-Column KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-3 border border-neutral-200 bg-white rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-neutral-200">
        <div className="p-5">
          <p className="text-xs font-medium text-neutral-500">Solicitações Pendentes</p>
          <p className="mt-2 text-2xl font-semibold text-amber-700 font-mono tabular-nums">
            {counts.pending}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            Aguardando aprovação do gestor
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-neutral-500">Usuários Autorizados</p>
          <p className="mt-2 text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
            {counts.approved}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            Com acesso ativo ao OperaçãoSafra
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-neutral-500">Acessos Recusados</p>
          <p className="mt-2 text-2xl font-semibold text-neutral-900 font-mono tabular-nums">
            {counts.rejected}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            Podem ser reavaliados a qualquer momento
          </p>
        </div>
      </section>

      {/* Filter Toolbar */}
      <div className="bg-white border border-neutral-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-neutral-100 rounded-lg">
          {[
            { id: 'all' as const, label: `Todos (${requests.length})` },
            { id: 'pending' as const, label: `Pendentes (${counts.pending})` },
            { id: 'approved' as const, label: `Aprovados (${counts.approved})` },
            { id: 'rejected' as const, label: `Recusados (${counts.rejected})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterStatus(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                filterStatus === tab.id
                  ? 'bg-white text-neutral-900 shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome, e-mail ou função..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-neutral-50 border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
          />
        </div>
      </div>

      {/* Requests List */}
      <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-neutral-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-700" />
              Gerenciamento de Acessos e Cadastros
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5">
              Apenas o gestor (<span className="font-mono">{MANAGER_EMAIL}</span>) pode aceitar,
              recusar ou alterar permissões da equipe
            </p>
          </div>
        </div>

        {filteredRequests.length === 0 ? (
          <div className="p-8 text-center text-sm text-neutral-500">
            Nenhuma solicitação encontrada para este filtro.
          </div>
        ) : (
          <div className="divide-y divide-neutral-200">
            {filteredRequests.map((item) => {
              const isSelfGestor = isManagerEmail(item.email);
              const selectedRole =
                roleDrafts[item.uid] ||
                (item.approvedRole !== 'Pendente' ? item.approvedRole : item.requestedRole);
              const isBusy = busyUid === item.uid;

              return (
                <div
                  key={item.uid}
                  className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-neutral-50/70 transition-colors"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-neutral-900">
                        {item.fullName}
                      </span>
                      {item.status === 'pending' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200 rounded-md">
                          <Clock className="w-3 h-3" />
                          Pendente
                        </span>
                      )}
                      {item.status === 'approved' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-md">
                          <UserCheck className="w-3 h-3" />
                          Aprovado · {item.approvedRole}
                        </span>
                      )}
                      {item.status === 'rejected' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-red-50 text-red-800 border border-red-200 rounded-md">
                          <XCircle className="w-3 h-3" />
                          Recusado
                        </span>
                      )}
                      {isSelfGestor && (
                        <span className="px-2 py-0.5 text-[11px] font-medium bg-neutral-900 text-white rounded-md">
                          Gestor Principal
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-neutral-600 flex flex-wrap items-center gap-2">
                      <span className="font-mono text-neutral-800">{item.email}</span>
                      {item.phone && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{item.phone}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>Cargo solicitado: {item.requestedRole}</span>
                    </p>

                    {item.justification && (
                      <p className="text-xs text-neutral-500">{item.justification}</p>
                    )}

                    {item.status === 'rejected' && item.rejectionReason && (
                      <p className="text-xs text-red-700">
                        Motivo da recusa: {item.rejectionReason}
                      </p>
                    )}
                  </div>

                  {!isSelfGestor && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <select
                        value={selectedRole}
                        onChange={(e) =>
                          setRoleDrafts((prev) => ({
                            ...prev,
                            [item.uid]: e.target.value as UserFarmRole,
                          }))
                        }
                        disabled={isBusy}
                        aria-label={`Função para ${item.fullName}`}
                        className="px-2.5 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                      >
                        {ASSIGNABLE_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => void handleApprove(item)}
                        disabled={isBusy}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        {item.status === 'approved' ? 'Atualizar Cargo' : 'Aceitar'}
                      </button>

                      {item.status !== 'rejected' && (
                        <button
                          type="button"
                          onClick={() => {
                            setRejectTarget(item);
                            setRejectReason(item.rejectionReason || '');
                          }}
                          disabled={isBusy}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-60 rounded-lg cursor-pointer"
                        >
                          <UserX className="w-3.5 h-3.5" />
                          {item.status === 'approved' ? 'Revogar' : 'Recusar'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleDelete(item)}
                        disabled={isBusy}
                        title="Excluir registro"
                        className="p-1.5 text-neutral-400 hover:text-red-700 border border-neutral-200 hover:border-red-200 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Role Permissions Reference */}
      <section className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-neutral-200">
          <h3 className="text-sm font-semibold text-neutral-900">
            Permissões por Perfil de Acesso
          </h3>
          <p className="text-xs text-neutral-500 mt-0.5">
            O cargo atribuído ao usuário define automaticamente os módulos e lançamentos liberados
          </p>
        </div>
        <div className="divide-y divide-neutral-200">
          {ROLE_CAPABILITY_SUMMARIES.map((item) => (
            <div
              key={item.role}
              className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
            >
              <span className="font-semibold text-neutral-900 shrink-0 sm:w-44">
                {item.role}
              </span>
              <span className="text-neutral-600 flex-1">{item.summary}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Reject Reason Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 bg-neutral-950/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-neutral-200 rounded-xl w-full max-w-md shadow-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-neutral-200">
              <h3 className="text-sm font-semibold text-neutral-900">
                {rejectTarget.status === 'approved' ? 'Revogar Acesso' : 'Recusar Solicitação'}
              </h3>
              <p className="text-xs text-neutral-500 mt-0.5">
                {rejectTarget.fullName} ({rejectTarget.email})
              </p>
            </div>
            <form onSubmit={handleConfirmReject} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                  Motivo / Observação (opcional)
                </label>
                <textarea
                  rows={3}
                  maxLength={300}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Ex.: Usuário ainda não vinculado à equipe desta safra."
                  className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-600/20 focus:border-red-600 resize-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRejectTarget(null);
                    setRejectReason('');
                  }}
                  className="px-3.5 py-2 text-xs font-medium text-neutral-700 border border-neutral-300 rounded-lg hover:bg-neutral-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busyUid === rejectTarget.uid}
                  className="px-3.5 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  Confirmar Recusa
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
