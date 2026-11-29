import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BellRing,
  Building2,
  CheckCircle2,
  FileText,
  Mail,
  MessageCircle,
  PackageCheck,
  PackagePlus,
  Pencil,
  Search,
  ShoppingCart,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  FarmState,
  InputCategory,
  InputUnit,
  InventoryItem,
  MovementType,
  PurchaseOrder,
  Supplier,
  SupplierCategory,
} from '../types/agro';
import {
  formatCurrencyBRL,
  formatDateTimeBR,
  formatNumberBR,
} from '../utils/geometry';
import { PurchaseWorkflowModal } from './PurchaseWorkflowModal';
import { authorizedFetch } from '../firebase';
import type { FarmPermissions } from '../utils/permissions';

interface InventoryViewProps {
  state: FarmState;
  permissions: FarmPermissions;
  onRefresh: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
  initialPurchaseItemId?: string | null;
  onConsumeInitialPurchase?: () => void;
}

const CATEGORIES: Array<'Todos' | InputCategory> = [
  'Todos',
  'Sementes',
  'Fertilizantes',
  'Defensivos',
  'Combustível',
];

export const InventoryView: React.FC<InventoryViewProps> = ({
  state,
  permissions,
  onNotify,
  initialPurchaseItemId,
  onConsumeInitialPurchase,
}) => {
  const { canManageInventory } = permissions;
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'Todos' | InputCategory>('Todos');
  const [activeSubTab, setActiveSubTab] = useState<'stock' | 'orders' | 'suppliers' | 'ledger'>('stock');

  // Purchase Workflow Modal state
  const [purchaseModalItem, setPurchaseModalItem] = useState<InventoryItem | null>(null);
  const [purchaseModalOrder, setPurchaseModalOrder] = useState<PurchaseOrder | null>(null);

  // Open purchase workflow automatically if navigated from Overview "Repor"
  React.useEffect(() => {
    if (initialPurchaseItemId && canManageInventory) {
      const target = state.inventory.find((i) => i.id === initialPurchaseItemId);
      if (target) {
        setPurchaseModalOrder(null);
        setPurchaseModalItem(target);
      }
      onConsumeInitialPurchase?.();
    }
  }, [initialPurchaseItemId, state.inventory, onConsumeInitialPurchase, canManageInventory]);

  // Supplier modal state
  const [showSupplierModal, setShowSupplierModal] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [supName, setSupName] = useState('');
  const [supCnpj, setSupCnpj] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supWhatsapp, setSupWhatsapp] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supCategory, setSupCategory] = useState<SupplierCategory>('Defensivos');
  const [supTerms, setSupTerms] = useState('28/56 dias');
  const [supCity, setSupCity] = useState('');

  // Movement modal state
  const [movementModalItem, setMovementModalItem] = useState<InventoryItem | null>(null);
  const [movementType, setMovementType] = useState<MovementType>('Entrada');
  const [movementQty, setMovementQty] = useState('');
  const [movementUnitCost, setMovementUnitCost] = useState('');
  const [movementTotalCost, setMovementTotalCost] = useState('');
  const [movementCostMode, setMovementCostMode] = useState<'weighted' | 'replace' | 'keep'>('weighted');
  const [movementOperator, setMovementOperator] = useState('Almoxarifado Central');
  const [movementPlotId, setMovementPlotId] = useState('');
  const [movementNotes, setMovementNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Edit item value/metadata modal state
  const [editItem, setEditItem] = useState<InventoryItem | null>(null);
  const [editUnitCost, setEditUnitCost] = useState('');
  const [editMinStock, setEditMinStock] = useState('');
  const [editAlertEnabled, setEditAlertEnabled] = useState(true);
  const [editBatch, setEditBatch] = useState('');
  const [editWarehouse, setEditWarehouse] = useState('');

  // Batch Threshold Config Modal state
  const [showThresholdModal, setShowThresholdModal] = useState(false);
  const [thresholdDrafts, setThresholdDrafts] = useState<
    Record<string, { minStock: string; alertEnabled: boolean }>
  >({});

  // New item modal state
  const [showNewItemModal, setShowNewItemModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newActive, setNewActive] = useState('');
  const [newCategory, setNewCategory] = useState<InputCategory>('Defensivos');
  const [newUnit, setNewUnit] = useState<InputUnit>('L');
  const [newBatch, setNewBatch] = useState('');
  const [newStock, setNewStock] = useState('');
  const [newMinStock, setNewMinStock] = useState('100');
  const [newUnitCost, setNewUnitCost] = useState('');
  const [newWarehouse, setNewWarehouse] = useState('Galpão Defensivos A');

  const filteredInventory = useMemo(() => {
    return state.inventory.filter((item) => {
      const matchesCat = category === 'Todos' || item.category === category;
      const q = search.trim().toLowerCase();
      const matchesQuery =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.activeIngredient.toLowerCase().includes(q) ||
        item.batch.toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
  }, [state.inventory, category, search]);

  const filteredMovements = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return state.movements;
    return state.movements.filter(
      (m) =>
        m.itemName.toLowerCase().includes(q) ||
        m.operator.toLowerCase().includes(q) ||
        (m.plotName || '').toLowerCase().includes(q) ||
        m.notes.toLowerCase().includes(q)
    );
  }, [state.movements, search]);

  const filteredInventoryValue = useMemo(
    () => filteredInventory.reduce((sum, item) => sum + item.stock * item.unitCost, 0),
    [filteredInventory]
  );

  const filteredSuppliers = useMemo(() => {
    const list = state.suppliers || [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.cnpj.toLowerCase().includes(q) ||
        s.contactName.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        s.city.toLowerCase().includes(q)
    );
  }, [state.suppliers, search]);

  const filteredOrders = useMemo(() => {
    const list = state.purchaseOrders || [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (o) =>
        o.orderNumber.toLowerCase().includes(q) ||
        o.itemName.toLowerCase().includes(q) ||
        o.supplierName.toLowerCase().includes(q) ||
        o.buyerName.toLowerCase().includes(q)
    );
  }, [state.purchaseOrders, search]);

  const openPurchaseForItem = (item: InventoryItem) => {
    setPurchaseModalOrder(null);
    setPurchaseModalItem(item);
  };

  const openPurchaseOrder = (order: PurchaseOrder) => {
    setPurchaseModalItem(null);
    setPurchaseModalOrder(order);
  };

  const openCreateSupplier = () => {
    setEditingSupplier(null);
    setSupName('');
    setSupCnpj('');
    setSupContact('');
    setSupWhatsapp('');
    setSupEmail('');
    setSupCategory('Defensivos');
    setSupTerms('28/56 dias');
    setSupCity('');
    setShowSupplierModal(true);
  };

  const openEditSupplier = (sup: Supplier) => {
    setEditingSupplier(sup);
    setSupName(sup.name);
    setSupCnpj(sup.cnpj);
    setSupContact(sup.contactName);
    setSupWhatsapp(sup.whatsapp);
    setSupEmail(sup.email);
    setSupCategory(sup.category);
    setSupTerms(sup.paymentTerms);
    setSupCity(sup.city);
    setShowSupplierModal(true);
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supName.trim()) {
      onNotify('Informe o nome / razão social do fornecedor.', true);
      return;
    }
    setIsSubmitting(true);
    try {
      const payload = {
        name: supName,
        cnpj: supCnpj,
        contactName: supContact,
        whatsapp: supWhatsapp,
        email: supEmail,
        category: supCategory,
        paymentTerms: supTerms,
        city: supCity,
      };
      const res = editingSupplier
        ? await authorizedFetch(`/api/suppliers/${editingSupplier.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          })
        : await authorizedFetch('/api/suppliers', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Erro ao salvar fornecedor.', true);
        return;
      }
      onNotify(
        editingSupplier
          ? `Fornecedor "${data.name}" atualizado.`
          : `Fornecedor "${data.name}" cadastrado.`
      );
      setShowSupplierModal(false);
    } catch {
      onNotify('Falha de rede ao salvar fornecedor.', true);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteSupplier = async (sup: Supplier) => {
    setIsSubmitting(true);
    try {
      const res = await authorizedFetch(`/api/suppliers/${sup.id}`, { method: 'DELETE' });
      if (!res.ok) {
        onNotify('Erro ao remover fornecedor.', true);
        return;
      }
      onNotify(`Fornecedor "${sup.name}" removido.`);
    } catch {
      onNotify('Falha ao remover fornecedor.', true);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReceiveOrderDirect = async (order: PurchaseOrder) => {
    setIsSubmitting(true);
    try {
      const res = await authorizedFetch(`/api/purchase-orders/${order.id}/receive`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Erro ao receber ordem de compra.', true);
        return;
      }
      onNotify(
        `${order.orderNumber} recebida no estoque (+${formatNumberBR(order.quantity, 1)} ${order.unit}).`
      );
    } catch {
      onNotify('Falha de rede ao confirmar recebimento.', true);
    } finally {
      setIsSubmitting(false);
    }
  };

  const openMovement = (item: InventoryItem, type: MovementType) => {
    setMovementModalItem(item);
    setMovementType(type);
    setMovementQty('');
    setMovementUnitCost(item.unitCost > 0 ? String(item.unitCost) : '');
    setMovementTotalCost('');
    setMovementCostMode('weighted');
    setMovementOperator(type === 'Entrada' ? 'Almoxarifado Central' : 'Equipe de Campo');
    setMovementPlotId('');
    setMovementNotes('');
  };

  const handleMovementQtyChange = (val: string) => {
    setMovementQty(val);
    const q = Number(val);
    const u = Number(movementUnitCost);
    if (Number.isFinite(q) && q > 0 && Number.isFinite(u) && u >= 0) {
      setMovementTotalCost((q * u).toFixed(2));
    } else if (!val) {
      setMovementTotalCost('');
    }
  };

  const handleMovementUnitCostChange = (val: string) => {
    setMovementUnitCost(val);
    const q = Number(movementQty);
    const u = Number(val);
    if (Number.isFinite(q) && q > 0 && Number.isFinite(u) && u >= 0) {
      setMovementTotalCost((q * u).toFixed(2));
    }
  };

  const handleMovementTotalCostChange = (val: string) => {
    setMovementTotalCost(val);
    const q = Number(movementQty);
    const t = Number(val);
    if (Number.isFinite(q) && q > 0 && Number.isFinite(t) && t >= 0) {
      setMovementUnitCost((t / q).toFixed(2));
    }
  };

  const openEditItem = (item: InventoryItem) => {
    setEditItem(item);
    setEditUnitCost(String(item.unitCost));
    setEditMinStock(String(item.minStock));
    setEditAlertEnabled(item.alertEnabled !== false);
    setEditBatch(item.batch);
    setEditWarehouse(item.warehouse);
  };

  const openThresholdModal = () => {
    const drafts: Record<string, { minStock: string; alertEnabled: boolean }> = {};
    for (const item of state.inventory) {
      drafts[item.id] = {
        minStock: String(item.minStock),
        alertEnabled: item.alertEnabled !== false,
      };
    }
    setThresholdDrafts(drafts);
    setShowThresholdModal(true);
  };

  const handleSaveThresholds = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const payload = state.inventory.map((item) => {
        const draft = thresholdDrafts[item.id];
        return {
          id: item.id,
          minStock: Math.max(0, Number(draft?.minStock ?? item.minStock)),
          alertEnabled: draft ? draft.alertEnabled : item.alertEnabled !== false,
        };
      });
      const res = await authorizedFetch('/api/inventory/thresholds', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ thresholds: payload }),
      });
      if (!res.ok) {
        onNotify('Erro ao salvar limites de estoque mínimo.', true);
        return;
      }
      onNotify('Limites de estoque mínimo atualizados e alertas reavaliados.');
      setShowThresholdModal(false);
    } catch {
      onNotify('Falha de rede ao salvar limites.', true);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDismissNotification = async (id: string) => {
    try {
      await authorizedFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
    } catch {
      onNotify('Erro ao dispensar notificação.', true);
    }
  };

  const handleDismissAllNotifications = async () => {
    try {
      await authorizedFetch('/api/notifications/read-all', { method: 'POST' });
    } catch {
      onNotify('Erro ao dispensar notificações.', true);
    }
  };

  const handleSaveEditItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editItem) return;
    const cost = Number(editUnitCost);
    if (!Number.isFinite(cost) || cost < 0) {
      onNotify('Informe um valor unitário válido (maior ou igual a zero).', true);
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await authorizedFetch(`/api/inventory/${editItem.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          unitCost: cost,
          minStock: Number(editMinStock || 0),
          alertEnabled: editAlertEnabled,
          batch: editBatch,
          warehouse: editWarehouse,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Erro ao atualizar valor do insumo.', true);
        return;
      }
      onNotify(
        `Cadastro de ${editItem.name} atualizado (${formatCurrencyBRL(cost)}/${editItem.unit}).`
      );
      setEditItem(null);
    } catch {
      onNotify('Falha ao atualizar cadastro do insumo.', true);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!movementModalItem) return;
    const qty = Number(movementQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      onNotify('Informe uma quantidade válida maior que zero.', true);
      return;
    }

    const parsedUnitCost =
      movementType === 'Entrada' && movementUnitCost !== ''
        ? Number(movementUnitCost)
        : undefined;

    if (
      parsedUnitCost !== undefined &&
      (!Number.isFinite(parsedUnitCost) || parsedUnitCost < 0)
    ) {
      onNotify('Informe um valor unitário válido.', true);
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await authorizedFetch('/api/movements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemId: movementModalItem.id,
          type: movementType,
          quantity: qty,
          operator: movementOperator,
          plotId: movementPlotId || undefined,
          notes: movementNotes || `${movementType} registrada no estoque`,
          unitCost: parsedUnitCost,
          updateItemCost: movementCostMode !== 'keep',
          costMode: movementCostMode === 'replace' ? 'replace' : 'weighted',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Erro ao registrar movimentação.', true);
        return;
      }
      onNotify(
        `${movementType} de ${formatNumberBR(qty, 1)} ${movementModalItem.unit} em ${movementModalItem.name} registrada.`
      );
      setMovementModalItem(null);
    } catch {
      onNotify('Falha de comunicação ao salvar movimentação.', true);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      onNotify('Informe o nome comercial do insumo.', true);
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await authorizedFetch('/api/inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newName,
          activeIngredient: newActive,
          category: newCategory,
          unit: newUnit,
          batch: newBatch,
          stock: Number(newStock || 0),
          minStock: Number(newMinStock || 50),
          unitCost: Number(newUnitCost || 0),
          warehouse: newWarehouse,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Não foi possível cadastrar o insumo.', true);
        return;
      }
      onNotify(`Insumo "${data.name}" adicionado ao estoque.`);
      setShowNewItemModal(false);
      setNewName('');
      setNewActive('');
      setNewBatch('');
      setNewStock('');
      setNewUnitCost('');
    } catch {
      onNotify('Erro ao cadastrar insumo.', true);
    } finally {
      setIsSubmitting(false);
    }
  };

  const unreadNotifications = useMemo(
    () => (state.notifications || []).filter((n) => !n.read),
    [state.notifications]
  );

  return (
    <div className="space-y-6">
      {/* Automatic Low-Stock Notifications Panel */}
      {unreadNotifications.length > 0 && (
        <section className="bg-amber-50/70 border border-amber-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-amber-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
              <BellRing className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                Notificações Automáticas de Estoque Mínimo ({unreadNotifications.length})
              </span>
            </div>
            {canManageInventory && (
              <button
                onClick={handleDismissAllNotifications}
                className="text-xs font-medium text-amber-900 hover:underline underline-offset-4 cursor-pointer"
              >
                Dispensar todas
              </button>
            )}
          </div>
          <div className="divide-y divide-amber-200/70">
            {unreadNotifications.map((notif) => {
              const targetItem = state.inventory.find((i) => i.id === notif.itemId);
              return (
                <div
                  key={notif.id}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertTriangle
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        notif.severity === 'critical' ? 'text-red-600' : 'text-amber-700'
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="font-medium text-neutral-900">{notif.message}</p>
                      <p className="text-neutral-600 font-mono tabular-nums mt-0.5">
                        Detectado em {formatDateTimeBR(notif.createdAt)} ·{' '}
                        {notif.severity === 'critical' ? 'Nível Crítico' : 'Ponto de Reposição'}
                      </p>
                    </div>
                  </div>
                  {canManageInventory && (
                    <div className="flex items-center gap-2 shrink-0">
                      {targetItem && (
                        <button
                          onClick={() => openPurchaseForItem(targetItem)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <ShoppingCart className="w-3.5 h-3.5" />
                          Repor Agora
                        </button>
                      )}
                      <button
                        onClick={() => handleDismissNotification(notif.id)}
                        className="px-2.5 py-1.5 font-medium text-neutral-700 bg-white border border-amber-300 hover:bg-neutral-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Dispensar
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-neutral-200/70 rounded-lg">
            <button
              onClick={() => setActiveSubTab('stock')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeSubTab === 'stock'
                  ? 'bg-white text-neutral-900 shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              Saldos em Tempo Real
            </button>
            <button
              onClick={() => setActiveSubTab('orders')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeSubTab === 'orders'
                  ? 'bg-white text-neutral-900 shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              Ordens de Compra ({(state.purchaseOrders || []).length})
            </button>
            <button
              onClick={() => setActiveSubTab('suppliers')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeSubTab === 'suppliers'
                  ? 'bg-white text-neutral-900 shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              Fornecedores ({(state.suppliers || []).length})
            </button>
            <button
              onClick={() => setActiveSubTab('ledger')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeSubTab === 'ledger'
                  ? 'bg-white text-neutral-900 shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              Movimentações ({state.movements.length})
            </button>
          </div>

          {activeSubTab === 'stock' && (
            <div className="flex flex-wrap items-center gap-1 p-1 bg-neutral-200/70 rounded-lg">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setCategory(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    category === cat
                      ? 'bg-white text-neutral-900 shadow-xs'
                      : 'text-neutral-600 hover:text-neutral-900'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:w-56">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                activeSubTab === 'suppliers'
                  ? 'Buscar fornecedor, CNPJ...'
                  : activeSubTab === 'orders'
                  ? 'Buscar OC, insumo, fornecedor...'
                  : 'Buscar insumo, lote...'
              }
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-neutral-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
            />
          </div>
          {canManageInventory &&
            (activeSubTab === 'suppliers' ? (
              <button
                onClick={openCreateSupplier}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Building2 className="w-4 h-4" />
                Novo Fornecedor
              </button>
            ) : (
              <>
                <button
                  onClick={openThresholdModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-neutral-800 bg-white border border-neutral-300 hover:bg-neutral-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Limites de Estoque
                </button>
                <button
                  onClick={() => setShowNewItemModal(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <PackagePlus className="w-4 h-4" />
                  Novo Insumo
                </button>
              </>
            ))}
        </div>
      </div>

      {/* Main Content */}
      {activeSubTab === 'stock' ? (
        <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-neutral-200 bg-neutral-50/50 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-600">
            <span>
              {filteredInventory.length} {filteredInventory.length === 1 ? 'item exibido' : 'itens exibidos'}
            </span>
            <span className="font-mono tabular-nums">
              Valor total em estoque: <strong className="text-neutral-900">{formatCurrencyBRL(filteredInventoryValue)}</strong>
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50/70 text-xs font-medium text-neutral-500">
                  <th className="py-3 px-4">Insumo / Princípio Ativo</th>
                  <th className="py-3 px-4">Categoria · Depósito</th>
                  <th className="py-3 px-4">Lote</th>
                  <th className="py-3 px-4 text-right">Saldo Atual</th>
                  <th className="py-3 px-4 text-right">Estoque Mín.</th>
                  <th className="py-3 px-4 text-right">Valor Unit.</th>
                  <th className="py-3 px-4 text-right">Valor Total</th>
                  <th className="py-3 px-4">Situação</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 text-sm">
                {filteredInventory.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-neutral-500">
                      Nenhum insumo encontrado com os filtros aplicados.
                    </td>
                  </tr>
                ) : (
                  filteredInventory.map((item) => {
                    const isCritical = item.stock <= item.minStock * 0.6;
                    const isLow = item.stock <= item.minStock;
                    const totalItemValue = item.stock * item.unitCost;
                    return (
                      <tr key={item.id} className="hover:bg-neutral-50/80 transition-colors">
                        <td className="py-3 px-4">
                          <p className="font-medium text-neutral-900">{item.name}</p>
                          <p className="text-xs text-neutral-500 mt-0.5">
                            {item.activeIngredient}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-xs text-neutral-600">
                          {item.category} · {item.warehouse}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-neutral-600 tabular-nums">
                          {item.batch}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold text-neutral-900 tabular-nums whitespace-nowrap">
                          {formatNumberBR(item.stock, item.unit === 'sc' ? 0 : 1)} {item.unit}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-neutral-500 tabular-nums whitespace-nowrap">
                          {canManageInventory ? (
                            <button
                              onClick={openThresholdModal}
                              title="Configurar limite mínimo personalizado"
                              className="hover:text-emerald-700 underline decoration-neutral-300 underline-offset-4 cursor-pointer"
                            >
                              {formatNumberBR(item.minStock, 0)} {item.unit}
                            </button>
                          ) : (
                            <span>
                              {formatNumberBR(item.minStock, 0)} {item.unit}
                            </span>
                          )}
                          {item.alertEnabled === false && (
                            <p className="text-[10px] text-neutral-400 font-sans">alerta pausado</p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-neutral-700 tabular-nums whitespace-nowrap">
                          {canManageInventory ? (
                            <button
                              onClick={() => openEditItem(item)}
                              title="Lançar ou editar valor unitário"
                              className="inline-flex items-center gap-1 hover:text-emerald-700 underline decoration-neutral-300 underline-offset-4 cursor-pointer"
                            >
                              {formatCurrencyBRL(item.unitCost)}/{item.unit}
                            </button>
                          ) : (
                            <span>
                              {formatCurrencyBRL(item.unitCost)}/{item.unit}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-medium text-neutral-900 tabular-nums whitespace-nowrap">
                          {formatCurrencyBRL(totalItemValue)}
                        </td>
                        <td className="py-3 px-4">
                          {isCritical ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              Crítico
                            </span>
                          ) : isLow ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              Reposição
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              Normal
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {canManageInventory ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                onClick={() => openPurchaseForItem(item)}
                                title="Elaborar orçamento e ordem de compra"
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <ShoppingCart className="w-3 h-3" />
                                Comprar
                              </button>
                              <button
                                onClick={() => openMovement(item, 'Entrada')}
                                className="px-2.5 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                + Entrada
                              </button>
                              <button
                                onClick={() => openMovement(item, 'Saída')}
                                className="px-2.5 py-1 text-xs font-medium text-neutral-700 border border-neutral-200 hover:bg-neutral-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                - Saída
                              </button>
                              <button
                                onClick={() => openEditItem(item)}
                                title="Editar valor e cadastro"
                                className="p-1.5 text-neutral-500 hover:text-neutral-900 border border-neutral-200 hover:bg-neutral-100 rounded-md transition-colors shrink-0 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-neutral-400">Somente leitura</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : activeSubTab === 'orders' ? (
        <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-neutral-200 bg-neutral-50/50 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-600">
            <span>
              {filteredOrders.length}{' '}
              {filteredOrders.length === 1 ? 'ordem / cotação' : 'ordens / cotações'}
            </span>
            <span>
              Clique em <strong>Continuar / Ver OC</strong> para acompanhar WhatsApp, Responsável ou Recebimento
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50/70 text-xs font-medium text-neutral-500">
                  <th className="py-3 px-4">Número OC</th>
                  <th className="py-3 px-4">Data</th>
                  <th className="py-3 px-4">Insumo · Qtd</th>
                  <th className="py-3 px-4">Fornecedor</th>
                  <th className="py-3 px-4">Responsável</th>
                  <th className="py-3 px-4 text-right">Valor Total</th>
                  <th className="py-3 px-4">Etapa Atual</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 text-sm">
                {filteredOrders.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-neutral-500">
                      Nenhuma cotação ou ordem de compra iniciada ainda. Clique em &quot;Repor Agora&quot; ou &quot;Comprar&quot; em um insumo para iniciar.
                    </td>
                  </tr>
                ) : (
                  filteredOrders.map((order) => (
                    <tr key={order.id} className="hover:bg-neutral-50/80 transition-colors">
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-neutral-900 whitespace-nowrap">
                        {order.orderNumber}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-neutral-500 tabular-nums whitespace-nowrap">
                        {formatDateTimeBR(order.createdAt)}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-neutral-900">{order.itemName}</p>
                        <p className="text-xs text-neutral-500 font-mono tabular-nums">
                          {formatNumberBR(order.quantity, 1)} {order.unit} ×{' '}
                          {formatCurrencyBRL(order.unitCost)}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs text-neutral-700">
                        <p className="font-medium text-neutral-900">{order.supplierName}</p>
                        <p className="text-neutral-500">{order.paymentTerms}</p>
                      </td>
                      <td className="py-3 px-4 text-xs text-neutral-700">
                        {order.buyerName}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-neutral-900 tabular-nums whitespace-nowrap">
                        {formatCurrencyBRL(order.totalCost)}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                        <span
                          className={
                            order.status === 'Recebida'
                              ? 'text-emerald-700'
                              : order.status === 'Ordem Emitida'
                              ? 'text-blue-700'
                              : order.status === 'Aguardando Responsável'
                              ? 'text-amber-700'
                              : 'text-neutral-600'
                          }
                        >
                          {order.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {canManageInventory ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              onClick={() => openPurchaseOrder(order)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-neutral-800 border border-neutral-300 hover:bg-neutral-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <FileText className="w-3 h-3" />
                              {order.status === 'Recebida' ? 'Ver OC' : 'Continuar'}
                            </button>
                            {order.status === 'Ordem Emitida' && (
                              <button
                                onClick={() => handleReceiveOrderDirect(order)}
                                disabled={isSubmitting}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <PackageCheck className="w-3 h-3" />
                                Receber
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-neutral-400">Somente leitura</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : activeSubTab === 'suppliers' ? (
        <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-neutral-200 bg-neutral-50/50 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-600">
            <span>
              {filteredSuppliers.length}{' '}
              {filteredSuppliers.length === 1 ? 'fornecedor cadastrado' : 'fornecedores cadastrados'}
            </span>
            <span>Utilizados automaticamente nas cotações e ordens de compra</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50/70 text-xs font-medium text-neutral-500">
                  <th className="py-3 px-4">Fornecedor / CNPJ</th>
                  <th className="py-3 px-4">Categoria</th>
                  <th className="py-3 px-4">Contato Comercial</th>
                  <th className="py-3 px-4">Canais Diretos</th>
                  <th className="py-3 px-4">Condição Padrão</th>
                  <th className="py-3 px-4">Cidade</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 text-sm">
                {filteredSuppliers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-neutral-500">
                      Nenhum fornecedor encontrado. Clique em &quot;Novo Fornecedor&quot; para cadastrar.
                    </td>
                  </tr>
                ) : (
                  filteredSuppliers.map((sup) => {
                    const waDigits = (sup.whatsapp || '').replace(/\D/g, '');
                    const waHref = waDigits
                      ? `https://wa.me/${waDigits.length <= 11 ? `55${waDigits}` : waDigits}`
                      : '';
                    return (
                      <tr key={sup.id} className="hover:bg-neutral-50/80 transition-colors">
                        <td className="py-3 px-4">
                          <p className="font-medium text-neutral-900">{sup.name}</p>
                          <p className="text-xs font-mono text-neutral-500 mt-0.5">{sup.cnpj}</p>
                        </td>
                        <td className="py-3 px-4 text-xs text-neutral-700">{sup.category}</td>
                        <td className="py-3 px-4 text-xs text-neutral-800">{sup.contactName}</td>
                        <td className="py-3 px-4 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            {waHref && (
                              <a
                                href={waHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-mono"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                {sup.whatsapp}
                              </a>
                            )}
                            {sup.email && (
                              <a
                                href={`mailto:${sup.email}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-neutral-700 hover:underline"
                              >
                                <Mail className="w-3.5 h-3.5" />
                                {sup.email}
                              </a>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-neutral-600">{sup.paymentTerms}</td>
                        <td className="py-3 px-4 text-xs text-neutral-600">{sup.city}</td>
                        <td className="py-3 px-4 text-right">
                          {canManageInventory ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                onClick={() => openEditSupplier(sup)}
                                title="Editar fornecedor"
                                className="p-1.5 text-neutral-500 hover:text-neutral-900 border border-neutral-200 hover:bg-neutral-100 rounded-md transition-colors cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleDeleteSupplier(sup)}
                                title="Remover fornecedor"
                                className="p-1.5 text-neutral-500 hover:text-red-700 border border-neutral-200 hover:bg-red-50 rounded-md transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-neutral-400">Somente leitura</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50/70 text-xs font-medium text-neutral-500">
                  <th className="py-3 px-4">Data / Hora</th>
                  <th className="py-3 px-4">Operação</th>
                  <th className="py-3 px-4">Insumo</th>
                  <th className="py-3 px-4">Destino / Origem</th>
                  <th className="py-3 px-4">Responsável</th>
                  <th className="py-3 px-4 text-right">Quantidade</th>
                  <th className="py-3 px-4 text-right">Custo Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 text-sm">
                {filteredMovements.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-neutral-500">
                      Nenhuma movimentação encontrada.
                    </td>
                  </tr>
                ) : (
                  filteredMovements.map((mov) => {
                    const isEntrada = mov.type === 'Entrada';
                    return (
                      <tr key={mov.id} className="hover:bg-neutral-50/80 transition-colors">
                        <td className="py-3 px-4 font-mono text-xs text-neutral-500 tabular-nums whitespace-nowrap">
                          {formatDateTimeBR(mov.timestamp)}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-medium ${
                              isEntrada ? 'text-emerald-700' : 'text-neutral-800'
                            }`}
                          >
                            {isEntrada ? (
                              <ArrowDownRight className="w-3.5 h-3.5" />
                            ) : (
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            )}
                            {mov.type}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-medium text-neutral-900">{mov.itemName}</p>
                          <p className="text-xs text-neutral-500">{mov.notes}</p>
                        </td>
                        <td className="py-3 px-4 text-xs text-neutral-600">
                          {mov.plotName || mov.machineName || 'Almoxarifado'}
                        </td>
                        <td className="py-3 px-4 text-xs text-neutral-700">
                          {mov.operator}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                            isEntrada ? 'text-emerald-700' : 'text-neutral-900'
                          }`}
                        >
                          {isEntrada ? '+' : '-'}
                          {formatNumberBR(mov.quantity, 1)} {mov.unit}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-neutral-600 tabular-nums whitespace-nowrap">
                          {formatCurrencyBRL(mov.totalCost)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Stock Movement Modal */}
      {movementModalItem && (
        <div className="fixed inset-0 z-50 bg-neutral-950/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-neutral-200 rounded-xl w-full max-w-md overflow-hidden shadow-lg">
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-neutral-900">
                  {movementType === 'Entrada' ? 'Registrar Entrada' : 'Registrar Saída'}
                </h3>
                <p className="text-xs text-neutral-500 mt-0.5">
                  {movementModalItem.name} · Saldo: {formatNumberBR(movementModalItem.stock, 1)}{' '}
                  {movementModalItem.unit}
                </p>
              </div>
              <button
                onClick={() => setMovementModalItem(null)}
                className="p-1.5 text-neutral-400 hover:text-neutral-700 rounded-lg cursor-pointer"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveMovement} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                  Quantidade ({movementModalItem.unit})
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  required
                  value={movementQty}
                  onChange={(e) => handleMovementQtyChange(e.target.value)}
                  placeholder={`Ex.: 120 ${movementModalItem.unit}`}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                />
              </div>

              {movementType === 'Entrada' && (
                <div className="p-3.5 rounded-lg bg-neutral-50 border border-neutral-200 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 mb-1">
                        Valor Unitário (R$/{movementModalItem.unit})
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={movementUnitCost}
                        onChange={(e) => handleMovementUnitCostChange(e.target.value)}
                        placeholder="0,00"
                        className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 mb-1">
                        Valor Total da Nota (R$)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={movementTotalCost}
                        onChange={(e) => handleMovementTotalCostChange(e.target.value)}
                        placeholder="0,00"
                        className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Atualização do Custo no Estoque
                    </label>
                    <select
                      value={movementCostMode}
                      onChange={(e) =>
                        setMovementCostMode(e.target.value as 'weighted' | 'replace' | 'keep')
                      }
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg"
                    >
                      <option value="weighted">Calcular custo médio ponderado</option>
                      <option value="replace">Substituir pelo novo valor unitário</option>
                      <option value="keep">Manter valor unitário atual no cadastro</option>
                    </select>
                  </div>
                </div>
              )}

              {movementType !== 'Entrada' && (
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Talhão de Destino (opcional)
                  </label>
                  <select
                    value={movementPlotId}
                    onChange={(e) => setMovementPlotId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                  >
                    <option value="">Uso geral / Ajuste interno</option>
                    {state.plots.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.name} ({p.areaHa} ha)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                  Responsável / Operador
                </label>
                <input
                  type="text"
                  value={movementOperator}
                  onChange={(e) => setMovementOperator(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                  Observação / Nota Fiscal
                </label>
                <input
                  type="text"
                  value={movementNotes}
                  onChange={(e) => setMovementNotes(e.target.value)}
                  placeholder={
                    movementType === 'Entrada'
                      ? 'Ex.: NF 52014 · Fornecedor AgroSul'
                      : 'Ex.: Aplicação complementar de bordadura'
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMovementModalItem(null)}
                  className="px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-100 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {isSubmitting ? 'Salvando...' : 'Confirmar Movimentação'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* New Inventory Item Modal */}
      {showNewItemModal && (
        <div className="fixed inset-0 z-50 bg-neutral-950/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-neutral-200 rounded-xl w-full max-w-lg overflow-hidden shadow-lg">
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-neutral-900">
                Cadastrar Novo Insumo
              </h3>
              <button
                onClick={() => setShowNewItemModal(false)}
                className="p-1.5 text-neutral-400 hover:text-neutral-700 rounded-lg cursor-pointer"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateItem} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Nome Comercial
                  </label>
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Ex.: Clorpirifós 480 EC"
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Princípio Ativo / Formulação
                  </label>
                  <input
                    type="text"
                    value={newActive}
                    onChange={(e) => setNewActive(e.target.value)}
                    placeholder="Ex.: Clorpirifós 480 g/L"
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Categoria
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as InputCategory)}
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  >
                    <option value="Defensivos">Defensivos</option>
                    <option value="Fertilizantes">Fertilizantes</option>
                    <option value="Sementes">Sementes</option>
                    <option value="Combustível">Combustível</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Unidade
                  </label>
                  <select
                    value={newUnit}
                    onChange={(e) => setNewUnit(e.target.value as InputUnit)}
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  >
                    <option value="L">Litros (L)</option>
                    <option value="kg">Quilos (kg)</option>
                    <option value="sc">Sacas (sc)</option>
                    <option value="un">Unidades (un)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Saldo Inicial
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={newStock}
                    onChange={(e) => setNewStock(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Estoque Mínimo
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={newMinStock}
                    onChange={(e) => setNewMinStock(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Valor Unitário (R$/{newUnit})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={newUnitCost}
                    onChange={(e) => setNewUnitCost(e.target.value)}
                    placeholder="0,00"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Lote / Depósito
                  </label>
                  <input
                    type="text"
                    value={newBatch}
                    onChange={(e) => setNewBatch(e.target.value)}
                    placeholder="LT-2026"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Local de Armazenamento
                  </label>
                  <input
                    type="text"
                    value={newWarehouse}
                    onChange={(e) => setNewWarehouse(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
              </div>

              {Number(newStock || 0) > 0 && Number(newUnitCost || 0) > 0 && (
                <div className="px-3.5 py-2.5 rounded-lg bg-neutral-50 border border-neutral-200 flex items-center justify-between text-xs">
                  <span className="text-neutral-600">Valor total do saldo inicial</span>
                  <span className="font-mono font-semibold text-neutral-900 tabular-nums">
                    {formatCurrencyBRL(Number(newStock) * Number(newUnitCost))}
                  </span>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewItemModal(false)}
                  className="px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-100 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {isSubmitting ? 'Cadastrando...' : 'Salvar Insumo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Item Value Modal */}
      {editItem && (
        <div className="fixed inset-0 z-50 bg-neutral-950/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-neutral-200 rounded-xl w-full max-w-md overflow-hidden shadow-lg">
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-neutral-900">
                  Lançar / Atualizar Valor do Insumo
                </h3>
                <p className="text-xs text-neutral-500 mt-0.5">
                  {editItem.name} · Saldo atual: {formatNumberBR(editItem.stock, 1)} {editItem.unit}
                </p>
              </div>
              <button
                onClick={() => setEditItem(null)}
                className="p-1.5 text-neutral-400 hover:text-neutral-700 rounded-lg cursor-pointer"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditItem} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Valor Unitário (R$/{editItem.unit})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={editUnitCost}
                    onChange={(e) => setEditUnitCost(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Estoque Mínimo ({editItem.unit})
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={editMinStock}
                    onChange={(e) => setEditMinStock(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Lote
                  </label>
                  <input
                    type="text"
                    value={editBatch}
                    onChange={(e) => setEditBatch(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Depósito
                  </label>
                  <input
                    type="text"
                    value={editWarehouse}
                    onChange={(e) => setEditWarehouse(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-neutral-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editAlertEnabled}
                  onChange={(e) => setEditAlertEnabled(e.target.checked)}
                  className="rounded border-neutral-300 text-emerald-700"
                />
                Disparar notificação automática quando saldo atingir o estoque mínimo
              </label>

              <div className="px-3.5 py-2.5 rounded-lg bg-neutral-50 border border-neutral-200 flex items-center justify-between text-xs">
                <span className="text-neutral-600">Novo valor total em estoque</span>
                <span className="font-mono font-semibold text-neutral-900 tabular-nums">
                  {formatCurrencyBRL(editItem.stock * Math.max(0, Number(editUnitCost || 0)))}
                </span>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditItem(null)}
                  className="px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-100 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {isSubmitting ? 'Salvando...' : 'Salvar Cadastro'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Batch Thresholds & Automatic Alerts Configuration Modal */}
      {showThresholdModal && (
        <div className="fixed inset-0 z-50 bg-neutral-950/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-neutral-200 rounded-xl w-full max-w-2xl overflow-hidden shadow-lg">
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-neutral-900">
                  Configurar Limites de Estoque Mínimo por Insumo
                </h3>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Notificações automáticas serão disparadas sempre que o saldo atingir ou ficar abaixo do limite definido
                </p>
              </div>
              <button
                onClick={() => setShowThresholdModal(false)}
                className="p-1.5 text-neutral-400 hover:text-neutral-700 rounded-lg cursor-pointer"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveThresholds}>
              <div className="max-h-[60vh] overflow-y-auto divide-y divide-neutral-200">
                {state.inventory.map((item) => {
                  const draft = thresholdDrafts[item.id] || {
                    minStock: String(item.minStock),
                    alertEnabled: item.alertEnabled !== false,
                  };
                  const draftMin = Math.max(0, Number(draft.minStock || 0));
                  const willTrigger = draft.alertEnabled && item.stock <= draftMin;

                  return (
                    <div
                      key={item.id}
                      className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-neutral-900 truncate">
                          {item.name}
                        </p>
                        <p className="text-xs text-neutral-500 font-mono tabular-nums mt-0.5">
                          Saldo atual: {formatNumberBR(item.stock, 1)} {item.unit} ·{' '}
                          {willTrigger ? (
                            <span className="text-amber-700 font-sans font-medium">
                              Abaixo do limite (dispara alerta)
                            </span>
                          ) : (
                            <span className="text-emerald-700 font-sans font-medium">
                              Acima do limite
                            </span>
                          )}
                        </p>
                      </div>

                      <div className="flex items-center gap-4 shrink-0">
                        <div className="flex items-center gap-2">
                          <label className="text-xs text-neutral-600 whitespace-nowrap">
                            Mínimo ({item.unit}):
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={draft.minStock}
                            onChange={(e) =>
                              setThresholdDrafts((prev) => ({
                                ...prev,
                                [item.id]: { ...draft, minStock: e.target.value },
                              }))
                            }
                            className="w-24 px-2.5 py-1.5 text-xs font-mono bg-white border border-neutral-300 rounded-lg tabular-nums"
                          />
                        </div>

                        <label className="inline-flex items-center gap-2 text-xs text-neutral-700 cursor-pointer whitespace-nowrap">
                          <input
                            type="checkbox"
                            checked={draft.alertEnabled}
                            onChange={(e) =>
                              setThresholdDrafts((prev) => ({
                                ...prev,
                                [item.id]: { ...draft, alertEnabled: e.target.checked },
                              }))
                            }
                            className="rounded border-neutral-300 text-emerald-700"
                          />
                          Notificar
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="px-5 py-4 border-t border-neutral-200 bg-neutral-50 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowThresholdModal(false)}
                  className="px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-200/70 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {isSubmitting ? 'Salvando...' : 'Salvar Limites e Avaliar Alertas'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Supplier Create / Edit Modal */}
      {showSupplierModal && (
        <div className="fixed inset-0 z-50 bg-neutral-950/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-neutral-200 rounded-xl w-full max-w-lg overflow-hidden shadow-lg">
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-neutral-900">
                {editingSupplier ? 'Editar Fornecedor' : 'Cadastrar Novo Fornecedor'}
              </h3>
              <button
                onClick={() => setShowSupplierModal(false)}
                className="p-1.5 text-neutral-400 hover:text-neutral-700 rounded-lg cursor-pointer"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSupplier} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Razão Social / Nome Fantasia *
                  </label>
                  <input
                    type="text"
                    required
                    value={supName}
                    onChange={(e) => setSupName(e.target.value)}
                    placeholder="Ex.: AgroSul Insumos Agrícolas Ltda"
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    CNPJ
                  </label>
                  <input
                    type="text"
                    value={supCnpj}
                    onChange={(e) => setSupCnpj(e.target.value)}
                    placeholder="00.000.000/0001-00"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Categoria Principal
                  </label>
                  <select
                    value={supCategory}
                    onChange={(e) => setSupCategory(e.target.value as SupplierCategory)}
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  >
                    <option value="Defensivos">Defensivos</option>
                    <option value="Fertilizantes">Fertilizantes</option>
                    <option value="Sementes">Sementes</option>
                    <option value="Combustível">Combustível</option>
                    <option value="Geral">Geral</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Vendedor / Contato
                  </label>
                  <input
                    type="text"
                    value={supContact}
                    onChange={(e) => setSupContact(e.target.value)}
                    placeholder="Ex.: Marcelo Tavares"
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    WhatsApp (DDD + Número)
                  </label>
                  <input
                    type="text"
                    value={supWhatsapp}
                    onChange={(e) => setSupWhatsapp(e.target.value)}
                    placeholder="66999124580"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    E-mail Comercial
                  </label>
                  <input
                    type="email"
                    value={supEmail}
                    onChange={(e) => setSupEmail(e.target.value)}
                    placeholder="vendas@fornecedor.com.br"
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Condição de Pagamento Padrão
                  </label>
                  <input
                    type="text"
                    value={supTerms}
                    onChange={(e) => setSupTerms(e.target.value)}
                    placeholder="Ex.: 28/56 dias · Safra"
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Cidade / UF
                  </label>
                  <input
                    type="text"
                    value={supCity}
                    onChange={(e) => setSupCity(e.target.value)}
                    placeholder="Ex.: Sorriso - MT"
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowSupplierModal(false)}
                  className="px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-100 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {isSubmitting ? 'Salvando...' : 'Salvar Fornecedor'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Multi-step Purchase / Replenishment Workflow Modal */}
      {(purchaseModalItem || purchaseModalOrder) && (
        <PurchaseWorkflowModal
          state={state}
          initialItem={purchaseModalItem}
          existingOrder={purchaseModalOrder}
          onClose={() => {
            setPurchaseModalItem(null);
            setPurchaseModalOrder(null);
          }}
          onNotify={onNotify}
        />
      )}
    </div>
  );
};
