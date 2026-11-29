import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { signOut } from 'firebase/auth';
import { collection, onSnapshot } from 'firebase/firestore';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Menu,
  Package,
  Plus,
  ShieldCheck,
  Tractor,
  TrendingUp,
  X,
} from 'lucide-react';
import type { AccessRequest, ActiveTab, FarmState, MovementType } from './types/agro';
import { OverviewView } from './components/OverviewView';
import { FieldMapView } from './components/FieldMapView';
import { InventoryView } from './components/InventoryView';
import { MachineryView } from './components/MachineryView';
import { ProductivityView } from './components/ProductivityView';
import { FinancialReportsView } from './components/FinancialReportsView';
import { AccessControlView } from './components/AccessControlView';
import { AuthGate, useFarmAuth } from './components/AuthGate';
import {
  OperationType,
  auth,
  authorizedFetch,
  db,
  handleFirestoreError,
  isCloudFallbackActive,
} from './firebase';
import { formatNumberBR } from './utils/geometry';
import { subscribeCloudFarmState } from './utils/farmCloudApi';
import { getFarmPermissions } from './utils/permissions';

const ALL_NAV_ITEMS: Array<{ id: ActiveTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Visão Geral', icon: LayoutDashboard },
  { id: 'map', label: 'Mapa de Áreas', icon: MapIcon },
  { id: 'inventory', label: 'Estoque em Tempo Real', icon: Package },
  { id: 'machinery', label: 'Maquinário e Frota', icon: Tractor },
  { id: 'productivity', label: 'Produtividade e Safra', icon: BarChart3 },
  { id: 'financial', label: 'Relatórios Financeiros', icon: TrendingUp },
  { id: 'access', label: 'Controle de Acessos', icon: ShieldCheck },
];

export default function App() {
  const { user, authReady, accessRecord, accessLoading, isGestor, isApproved } = useFarmAuth();
  const [accessRequests, setAccessRequests] = useState<AccessRequest[]>([]);

  const permissions = useMemo(
    () => getFarmPermissions(isGestor ? 'Gestor' : accessRecord?.approvedRole, isGestor),
    [isGestor, accessRecord?.approvedRole]
  );

  const [state, setState] = useState<FarmState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [selectedMapPlotId, setSelectedMapPlotId] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [avatarError, setAvatarError] = useState(false);

  // Toast feedback
  const [toast, setToast] = useState<{ message: string; isError: boolean } | null>(null);
  const [pendingPurchaseItemId, setPendingPurchaseItemId] = useState<string | null>(null);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);
  const [mapsApiKey, setMapsApiKey] = useState<string>(
    import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ''
  );
  const [mapsConfigReady, setMapsConfigReady] = useState<boolean>(
    Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY)
  );

  useEffect(() => {
    const onQuota = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  useEffect(() => {
    if (!isApproved || mapsConfigReady) return;
    let active = true;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2500);
    authorizedFetch('/api/maps-config', { signal: ctrl.signal })
      .then((r) => r.json())
      .then((d: { apiKey?: string }) => {
        if (active && d.apiKey) {
          setMapsApiKey(d.apiKey);
        }
      })
      .catch(() => {
        // Fallback vector map handles missing/slow config seamlessly
      })
      .finally(() => {
        clearTimeout(timer);
        if (active) setMapsConfigReady(true);
      });
    return () => {
      active = false;
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [isApproved, mapsConfigReady]);

  // Quick global movement modal
  const [showQuickMovement, setShowQuickMovement] = useState(false);
  const [qmItemId, setQmItemId] = useState('');
  const [qmType, setQmType] = useState<MovementType>('Entrada');
  const [qmQty, setQmQty] = useState('');
  const [qmUnitCost, setQmUnitCost] = useState('');
  const [qmTotalCost, setQmTotalCost] = useState('');
  const [qmUpdateCost, setQmUpdateCost] = useState(true);
  const [qmPlotId, setQmPlotId] = useState('');
  const [qmMachineId, setQmMachineId] = useState('');
  const [qmOperator, setQmOperator] = useState('Almoxarifado Central');
  const [qmNotes, setQmNotes] = useState('');
  const [qmSubmitting, setQmSubmitting] = useState(false);

  // Track already-seen notifications so newly triggered low-stock alerts pop automatically
  const seenNotifIdsRef = useRef<Set<string> | null>(null);

  const notify = useCallback((message: string, isError = false) => {
    setToast({ message, isError });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const checkNewStockAlerts = useCallback(
    (nextState: FarmState) => {
      const notifications = nextState.notifications || [];
      if (seenNotifIdsRef.current === null) {
        seenNotifIdsRef.current = new Set(notifications.map((n) => n.id));
        return;
      }
      const unseen = notifications.filter(
        (n) => !n.read && !seenNotifIdsRef.current!.has(n.id)
      );
      for (const n of notifications) {
        seenNotifIdsRef.current.add(n.id);
      }
      if (unseen.length > 0) {
        const first = unseen[0];
        notify(
          unseen.length === 1
            ? `Alerta de estoque mínimo: ${first.message}`
            : `${unseen.length} insumos atingiram o limite mínimo (${first.itemName} e outros).`,
          true
        );
      }
    },
    [notify]
  );

  const fetchState = useCallback(async () => {
    if (!isApproved) return;
    try {
      const res = await authorizedFetch('/api/state');
      if (!res.ok) throw new Error('Falha ao carregar dados da fazenda.');
      const data = (await res.json()) as FarmState;
      checkNewStockAlerts(data);
      setState(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro inesperado.');
    }
  }, [checkNewStockAlerts, isApproved]);

  useEffect(() => {
    if (!isApproved) {
      setState(null);
      return;
    }

    let cancelled = false;
    let evtSource: EventSource | null = null;
    let unsubCloud: (() => void) | null = null;

    const initSync = async () => {
      await fetchState();
      if (cancelled) return;

      if (isCloudFallbackActive()) {
        unsubCloud = subscribeCloudFarmState(
          db,
          (nextState) => {
            checkNewStockAlerts(nextState);
            setState(nextState);
            setError(null);
          },
          (err) => {
            handleFirestoreError(err, OperationType.GET, 'farmState/main');
          }
        );
        return;
      }

      try {
        const res = await authorizedFetch('/api/stream-ticket', { method: 'POST' });
        if (!res.ok || cancelled) return;
        const { ticket } = (await res.json()) as { ticket?: string; cloudMode?: boolean };
        if (!ticket || cancelled) return;

        evtSource = new EventSource(`/api/stream?ticket=${encodeURIComponent(ticket)}`);
        evtSource.addEventListener('state_update', (event) => {
          try {
            const nextState = JSON.parse((event as MessageEvent).data) as FarmState;
            checkNewStockAlerts(nextState);
            setState(nextState);
            setError(null);
          } catch {
            // Ignore malformed SSE payload
          }
        });
      } catch {
        // Fallback: manual fetchState remains active
      }
    };

    void initSync();

    return () => {
      cancelled = true;
      evtSource?.close();
      unsubCloud?.();
    };
  }, [fetchState, checkNewStockAlerts, isApproved]);

  // Gestor-only real-time listener on all user access requests + backend sync
  useEffect(() => {
    if (!isGestor) {
      setAccessRequests([]);
      return;
    }

    const path = 'accessRequests';
    const unsub = onSnapshot(
      collection(db, path),
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as AccessRequest);
        setAccessRequests(rows);

        const approvedEmails: string[] = [];
        const approvedRoles: Record<string, string> = {};
        for (const r of rows) {
          if (r.status === 'approved') {
            const cleanEmail = r.email.trim().toLowerCase();
            approvedEmails.push(cleanEmail);
            approvedRoles[cleanEmail] = r.approvedRole;
          }
        }

        void authorizedFetch('/api/access/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ approvedEmails, approvedRoles }),
        });
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    );

    return () => unsub();
  }, [isGestor]);

  useEffect(() => {
    if (!permissions.allowedTabs.includes(activeTab)) {
      setActiveTab('overview');
    }
  }, [permissions.allowedTabs, activeTab]);

  const handleNavigate = (tab: ActiveTab, plotId?: string) => {
    setActiveTab(tab);
    if (plotId) {
      setSelectedMapPlotId(plotId);
    }
    setMobileNavOpen(false);
  };

  const handleStartPurchase = (itemId: string) => {
    setPendingPurchaseItemId(itemId);
    setActiveTab('inventory');
    setMobileNavOpen(false);
  };

  const openQuickMovement = () => {
    const defaultItem =
      (qmItemId && state?.inventory.find((i) => i.id === qmItemId)) || state?.inventory[0];
    if (defaultItem) {
      setQmItemId(defaultItem.id);
      setQmUnitCost(defaultItem.unitCost > 0 ? String(defaultItem.unitCost) : '');
    }
    setQmQty('');
    setQmTotalCost('');
    setQmUpdateCost(true);
    setQmNotes('');
    setShowQuickMovement(true);
  };

  const handleQuickQtyChange = (val: string) => {
    setQmQty(val);
    const q = Number(val);
    const u = Number(qmUnitCost);
    if (Number.isFinite(q) && q > 0 && Number.isFinite(u) && u >= 0) {
      setQmTotalCost((q * u).toFixed(2));
    } else if (!val) {
      setQmTotalCost('');
    }
  };

  const handleQuickUnitCostChange = (val: string) => {
    setQmUnitCost(val);
    const q = Number(qmQty);
    const u = Number(val);
    if (Number.isFinite(q) && q > 0 && Number.isFinite(u) && u >= 0) {
      setQmTotalCost((q * u).toFixed(2));
    }
  };

  const handleQuickTotalCostChange = (val: string) => {
    setQmTotalCost(val);
    const q = Number(qmQty);
    const t = Number(val);
    if (Number.isFinite(q) && q > 0 && Number.isFinite(t) && t >= 0) {
      setQmUnitCost((t / q).toFixed(2));
    }
  };

  const handleQuickMovementSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetItemId = qmItemId || state?.inventory[0]?.id;
    if (!targetItemId) return;
    setQmSubmitting(true);
    try {
      const parsedUnitCost =
        qmType === 'Entrada' && qmUnitCost !== '' ? Number(qmUnitCost) : undefined;
      const res = await authorizedFetch('/api/movements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemId: targetItemId,
          type: qmType,
          quantity: Number(qmQty),
          plotId: qmPlotId || undefined,
          machineId: qmMachineId || undefined,
          operator: qmOperator,
          notes: qmNotes,
          unitCost: parsedUnitCost,
          updateItemCost: qmUpdateCost,
          costMode: 'weighted',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || 'Erro ao registrar movimentação.', true);
        return;
      }
      notify(`Movimentação de ${data.itemName} registrada no estoque em tempo real.`);
      setShowQuickMovement(false);
    } catch {
      notify('Falha ao enviar movimentação.', true);
    } finally {
      setQmSubmitting(false);
    }
  };

  const navItems = useMemo(
    () => ALL_NAV_ITEMS.filter((item) => permissions.allowedTabs.includes(item.id)),
    [permissions.allowedTabs]
  );

  const pendingAccessCount = useMemo(
    () => accessRequests.filter((r) => r.status === 'pending').length,
    [accessRequests]
  );

  const currentSectionLabel =
    navItems.find((n) => n.id === activeTab)?.label || 'Visão Geral';

  const lowStockCount = state
    ? state.inventory.filter((i) => i.stock <= i.minStock).length
    : 0;

  if (!isApproved) {
    return (
      <AuthGate
        user={user}
        authReady={authReady}
        accessRecord={accessRecord}
        accessLoading={accessLoading}
      />
    );
  }

  const appShell = (
    <div className="min-h-screen bg-[#F6F7F4] text-neutral-900 flex">
      {/* Mobile Sidebar Backdrop */}
      {mobileNavOpen && (
        <div
          onClick={() => setMobileNavOpen(false)}
          className="fixed inset-0 z-40 bg-neutral-950/40 lg:hidden"
        />
      )}

      {/* Left Workspace Sidebar (256px) */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-white border-r border-neutral-200 flex flex-col justify-between transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div>
          <div className="h-16 px-5 border-b border-neutral-200 flex items-center justify-between">
            <span className="font-display text-lg font-bold tracking-tight text-neutral-900 whitespace-nowrap shrink-0">
              OperaçãoSafra
            </span>
            <button
              onClick={() => setMobileNavOpen(false)}
              className="p-1.5 text-neutral-500 hover:text-neutral-900 lg:hidden cursor-pointer"
              aria-label="Fechar menu"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="px-4 py-4 border-b border-neutral-100">
            <p className="text-xs font-medium text-neutral-900 truncate">
              {state?.farmName || 'Fazenda Santa Helena'}
            </p>
            <p className="text-xs text-neutral-500 mt-0.5">
              {state?.season || 'Safra 2026/27'} · Operação Integrada
            </p>
          </div>

          <nav className="p-3 space-y-1" aria-label="Navegação principal">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleNavigate(item.id)}
                  className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-emerald-50 text-emerald-900'
                      : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-emerald-700' : 'text-neutral-500'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'inventory' && lowStockCount > 0 && (
                    <span className="text-xs font-mono font-semibold text-amber-700 tabular-nums">
                      {lowStockCount}
                    </span>
                  )}
                  {item.id === 'access' && pendingAccessCount > 0 && (
                    <span className="px-1.5 py-0.5 text-[11px] font-mono font-semibold bg-amber-100 text-amber-800 rounded-md tabular-nums">
                      {pendingAccessCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Authenticated User Footer Profile + Logout */}
        <div className="p-4 border-t border-neutral-200 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            {!avatarError && user?.photoURL ? (
              <img
                src={user.photoURL}
                alt={accessRecord?.fullName || user.displayName || 'Usuário'}
                referrerPolicy="no-referrer"
                onError={() => setAvatarError(true)}
                className="w-9 h-9 rounded-lg object-cover border border-neutral-200 shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center text-xs font-semibold shrink-0">
                {(accessRecord?.fullName || user?.displayName || user?.email || 'OS')
                  .slice(0, 2)
                  .toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-semibold text-neutral-900 truncate">
                {accessRecord?.fullName || user?.displayName || 'Usuário'}
              </p>
              <p className="text-[11px] text-neutral-500 truncate">
                {isGestor ? 'Gestor' : accessRecord?.approvedRole || 'Autorizado'} ·{' '}
                {user?.email}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void signOut(auth)}
            title="Sair da conta"
            aria-label="Sair da conta"
            className="p-1.5 text-neutral-400 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {mapsQuotaExceeded && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}
        {/* Top Bar Contract: Breadcrumb left + 1 Primary Action right */}
        <header className="h-16 bg-white border-b border-neutral-200 px-4 sm:px-6 flex items-center justify-between gap-8 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="p-2 -ml-2 text-neutral-600 hover:text-neutral-900 lg:hidden cursor-pointer"
              aria-label="Abrir menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-neutral-500 hidden sm:inline whitespace-nowrap shrink-0">
                {state?.season || 'Safra 2026/27'}
              </span>
              <span className="text-neutral-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-display font-semibold text-neutral-900 truncate">
                {currentSectionLabel}
              </h1>
            </div>
          </div>

          {permissions.canUseQuickMovement && (
            <div className="flex items-center gap-3 shrink-0">
              <button
                onClick={openQuickMovement}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Nova Movimentação
              </button>
            </div>
          )}
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'access' && permissions.canManageAccess ? (
            <AccessControlView requests={accessRequests} onNotify={notify} />
          ) : error ? (
            <div className="bg-white border border-red-200 rounded-xl p-6 text-center">
              <AlertTriangle className="w-6 h-6 text-red-600 mx-auto mb-2" />
              <p className="text-sm font-medium text-neutral-900">{error}</p>
              <button
                onClick={fetchState}
                className="mt-3 px-4 py-2 text-xs font-medium text-white bg-neutral-900 rounded-lg cursor-pointer"
              >
                Tentar Novamente
              </button>
            </div>
          ) : !state ? (
            <div className="space-y-6 animate-pulse">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((k) => (
                  <div key={k} className="h-28 bg-white border border-neutral-200 rounded-xl" />
                ))}
              </div>
              <div className="h-96 bg-white border border-neutral-200 rounded-xl" />
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewView
                  state={state}
                  permissions={permissions}
                  onNavigate={handleNavigate}
                  onOpenQuickMovement={openQuickMovement}
                  onStartPurchase={handleStartPurchase}
                />
              )}
              {activeTab === 'map' && permissions.allowedTabs.includes('map') && (
                <FieldMapView
                  state={state}
                  permissions={permissions}
                  initialSelectedPlotId={selectedMapPlotId}
                  mapsApiKey={mapsApiKey}
                  mapsConfigReady={mapsConfigReady}
                  onNotify={notify}
                />
              )}
              {activeTab === 'inventory' && permissions.allowedTabs.includes('inventory') && (
                <InventoryView
                  state={state}
                  permissions={permissions}
                  onRefresh={fetchState}
                  onNotify={notify}
                  initialPurchaseItemId={pendingPurchaseItemId}
                  onConsumeInitialPurchase={() => setPendingPurchaseItemId(null)}
                />
              )}
              {activeTab === 'machinery' && permissions.allowedTabs.includes('machinery') && (
                <MachineryView state={state} permissions={permissions} onNotify={notify} />
              )}
              {activeTab === 'productivity' && permissions.allowedTabs.includes('productivity') && (
                <ProductivityView state={state} permissions={permissions} onNotify={notify} />
              )}
              {activeTab === 'financial' && permissions.allowedTabs.includes('financial') && (
                <FinancialReportsView state={state} onNotify={notify} />
              )}
            </>
          )}
        </main>
      </div>

      {/* Global Quick Movement Modal */}
      {showQuickMovement && state && (
        <div className="fixed inset-0 z-50 bg-neutral-950/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-neutral-200 rounded-xl w-full max-w-md overflow-hidden shadow-lg">
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-neutral-900">
                Movimentação Rápida de Insumo
              </h3>
              <button
                onClick={() => setShowQuickMovement(false)}
                className="p-1.5 text-neutral-400 hover:text-neutral-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleQuickMovementSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                  Tipo de Operação
                </label>
                <div className="grid grid-cols-3 gap-1 p-1 bg-neutral-100 rounded-lg">
                  {(['Entrada', 'Saída', 'Abastecimento'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setQmType(t)}
                      className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                        qmType === t
                          ? 'bg-white text-neutral-900 shadow-xs'
                          : 'text-neutral-600 hover:text-neutral-900'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                  Insumo
                </label>
                <select
                  value={qmItemId || state.inventory[0]?.id || ''}
                  onChange={(e) => {
                    setQmItemId(e.target.value);
                    const found = state.inventory.find((i) => i.id === e.target.value);
                    if (found) {
                      const nextUnit = found.unitCost > 0 ? String(found.unitCost) : '';
                      setQmUnitCost(nextUnit);
                      const q = Number(qmQty);
                      if (Number.isFinite(q) && q > 0 && found.unitCost >= 0) {
                        setQmTotalCost((q * found.unitCost).toFixed(2));
                      }
                    }
                  }}
                  className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                >
                  {state.inventory.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} ({formatNumberBR(item.stock, 1)} {item.unit})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Quantidade
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    required
                    value={qmQty}
                    onChange={(e) => handleQuickQtyChange(e.target.value)}
                    placeholder="Ex.: 100"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Responsável
                  </label>
                  <input
                    type="text"
                    value={qmOperator}
                    onChange={(e) => setQmOperator(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
              </div>

              {qmType === 'Entrada' && (
                <div className="p-3 rounded-lg bg-neutral-50 border border-neutral-200 space-y-2.5">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 mb-1">
                        Valor Unitário (R$)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={qmUnitCost}
                        onChange={(e) => handleQuickUnitCostChange(e.target.value)}
                        placeholder="0,00"
                        className="w-full px-3 py-1.5 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 mb-1">
                        Valor Total (R$)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={qmTotalCost}
                        onChange={(e) => handleQuickTotalCostChange(e.target.value)}
                        placeholder="0,00"
                        className="w-full px-3 py-1.5 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-neutral-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={qmUpdateCost}
                      onChange={(e) => setQmUpdateCost(e.target.checked)}
                      className="rounded border-neutral-300 text-emerald-700"
                    />
                    Atualizar custo médio do insumo no estoque
                  </label>
                </div>
              )}

              {qmType !== 'Entrada' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                      Talhão (opcional)
                    </label>
                    <select
                      value={qmPlotId}
                      onChange={(e) => setQmPlotId(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
                    >
                      <option value="">Nenhum</option>
                      {state.plots.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} · {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                      Máquina (opcional)
                    </label>
                    <select
                      value={qmMachineId}
                      onChange={(e) => setQmMachineId(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
                    >
                      <option value="">Nenhuma</option>
                      {state.machines.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.code} · {m.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                  Observação / Documento
                </label>
                <input
                  type="text"
                  value={qmNotes}
                  onChange={(e) => setQmNotes(e.target.value)}
                  placeholder="NF, lote ou motivo da saída"
                  className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowQuickMovement(false)}
                  className="px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-100 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={qmSubmitting}
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                >
                  {qmSubmitting ? 'Registrando...' : 'Salvar Movimentação'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 rounded-xl border shadow-lg flex items-center gap-2.5 text-xs font-medium ${
            toast.isError
              ? 'bg-red-50 border-red-200 text-red-900'
              : 'bg-neutral-900 border-neutral-800 text-white'
          }`}
        >
          {toast.isError ? (
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );

  if (mapsApiKey) {
    return (
      <APIProvider
        apiKey={mapsApiKey}
        libraries={['geometry', 'marker']}
        language="pt-BR"
        region="BR"
      >
        {appShell}
      </APIProvider>
    );
  }

  return appShell;
}
