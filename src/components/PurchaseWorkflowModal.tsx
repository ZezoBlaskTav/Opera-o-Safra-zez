import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  FileText,
  Mail,
  MessageCircle,
  PackageCheck,
  Plus,
  Send,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  FarmState,
  InventoryItem,
  PurchaseOrder,
  PurchaseOrderStatus,
  Supplier,
  SupplierCategory,
} from '../types/agro';
import {
  formatCurrencyBRL,
  formatDateTimeBR,
  formatNumberBR,
} from '../utils/geometry';
import { authorizedFetch } from '../firebase';

interface PurchaseWorkflowModalProps {
  state: FarmState;
  initialItem?: InventoryItem | null;
  existingOrder?: PurchaseOrder | null;
  onClose: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

function buildWhatsAppUrl(phoneRaw: string | undefined, message: string): string {
  const digits = (phoneRaw || '').replace(/\D/g, '');
  const fullDigits =
    digits.length > 0 && digits.length <= 11 ? `55${digits}` : digits;
  const base = fullDigits ? `https://wa.me/${fullDigits}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(message)}`;
}

function buildMailtoUrl(email: string | undefined, subject: string, body: string): string {
  const target = (email || '').trim();
  return `mailto:${target}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export const PurchaseWorkflowModal: React.FC<PurchaseWorkflowModalProps> = ({
  state,
  initialItem,
  existingOrder,
  onClose,
  onNotify,
}) => {
  const item = useMemo(() => {
    if (existingOrder) {
      return state.inventory.find((i) => i.id === existingOrder.itemId) || null;
    }
    return initialItem || null;
  }, [existingOrder, initialItem, state.inventory]);

  const initialStep: 1 | 2 | 3 = useMemo(() => {
    if (!existingOrder) return 1;
    if (existingOrder.status === 'Orçamento') return 1;
    if (existingOrder.status === 'Aguardando Responsável') return 2;
    return 3;
  }, [existingOrder]);

  const [step, setStep] = useState<1 | 2 | 3>(initialStep);
  const [activeOrder, setActiveOrder] = useState<PurchaseOrder | null>(
    existingOrder || null
  );

  // Sorted suppliers putting category matches first
  const sortedSuppliers = useMemo(() => {
    const list = [...(state.suppliers || [])];
    if (!item) return list;
    return list.sort((a, b) => {
      const aMatch = a.category === item.category ? 0 : 1;
      const bMatch = b.category === item.category ? 0 : 1;
      return aMatch - bMatch;
    });
  }, [state.suppliers, item]);

  // Step 1 fields
  const suggestedQty = useMemo(() => {
    if (existingOrder) return existingOrder.quantity;
    if (!item) return 100;
    const deficit = Math.max(item.minStock * 2 - item.stock, item.minStock);
    return Math.max(10, Math.ceil(deficit));
  }, [existingOrder, item]);

  const [supplierId, setSupplierId] = useState<string>(
    existingOrder?.supplierId || sortedSuppliers[0]?.id || ''
  );
  const [quantity, setQuantity] = useState<string>(String(suggestedQty));
  const [deliveryLocation, setDeliveryLocation] = useState<string>(
    existingOrder?.deliveryLocation || item?.warehouse || 'Almoxarifado Central'
  );
  const [quoteNotes, setQuoteNotes] = useState<string>(
    existingOrder?.quoteNotes || 'Entrega programada em até 5 dias úteis'
  );

  // Step 2 fields
  const defaultUnitCost = existingOrder?.unitCost ?? item?.unitCost ?? 0;
  const [unitCost, setUnitCost] = useState<string>(
    defaultUnitCost > 0 ? String(defaultUnitCost) : ''
  );
  const [totalCost, setTotalCost] = useState<string>(
    defaultUnitCost > 0
      ? (suggestedQty * defaultUnitCost).toFixed(2)
      : ''
  );
  const [paymentTerms, setPaymentTerms] = useState<string>(
    existingOrder?.paymentTerms ||
      sortedSuppliers.find((s) => s.id === (existingOrder?.supplierId || sortedSuppliers[0]?.id))
        ?.paymentTerms ||
      '28/56 dias'
  );
  const [buyerName, setBuyerName] = useState<string>(
    existingOrder?.buyerName || 'Roberto Mendes · Compras'
  );
  const [buyerContact, setBuyerContact] = useState<string>(
    existingOrder?.buyerContact || '66999401200'
  );

  // Inline quick-create supplier state
  const [showNewSupplier, setShowNewSupplier] = useState(false);
  const [supName, setSupName] = useState('');
  const [supCnpj, setSupCnpj] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supWhatsapp, setSupWhatsapp] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supCategory, setSupCategory] = useState<SupplierCategory>(
    item?.category || 'Geral'
  );
  const [supTerms, setSupTerms] = useState('28/56 dias');
  const [supCity, setSupCity] = useState('');

  const [isSaving, setIsSaving] = useState(false);
  const [copiedTag, setCopiedTag] = useState<string | null>(null);

  const selectedSupplier: Supplier | undefined = useMemo(
    () => (state.suppliers || []).find((s) => s.id === supplierId),
    [state.suppliers, supplierId]
  );

  // Keep payment terms synced when picking a different supplier in Step 1 if not edited
  useEffect(() => {
    if (!existingOrder && selectedSupplier && !activeOrder) {
      setPaymentTerms(selectedSupplier.paymentTerms || '28 dias');
    }
  }, [selectedSupplier, existingOrder, activeOrder]);

  // Quote message text (Step 1)
  const itemName = activeOrder?.itemName || item?.name || 'Insumo';
  const itemUnit = activeOrder?.unit || item?.unit || 'un';
  const numQty = Math.max(0, Number(quantity || 0));
  const numUnitCost = Math.max(0, Number(unitCost || 0));
  const numTotalCost = Math.round(numQty * numUnitCost * 100) / 100;

  const defaultQuoteMessage = useMemo(() => {
    return [
      `Olá${selectedSupplier?.contactName ? ` ${selectedSupplier.contactName}` : ''}, tudo bem?`,
      `Solicitamos orçamento para reposição na *${state.farmName}* (${state.season}):`,
      `• Produto: ${itemName}${item?.activeIngredient ? ` (${item.activeIngredient})` : ''}`,
      `• Quantidade: ${formatNumberBR(numQty, 1)} ${itemUnit}`,
      `• Local de entrega: ${deliveryLocation}`,
      `• Observações: ${quoteNotes || 'Informar prazo de entrega e condições de pagamento.'}`,
      `Por favor, retornar com valor unitário e disponibilidade.`,
    ].join('\n');
  }, [
    selectedSupplier,
    state.farmName,
    state.season,
    itemName,
    item?.activeIngredient,
    numQty,
    itemUnit,
    deliveryLocation,
    quoteNotes,
  ]);

  const [quoteMessageDraft, setQuoteMessageDraft] = useState<string>(defaultQuoteMessage);
  const [quoteMsgEdited, setQuoteMsgEdited] = useState(false);

  useEffect(() => {
    if (!quoteMsgEdited) {
      setQuoteMessageDraft(defaultQuoteMessage);
    }
  }, [defaultQuoteMessage, quoteMsgEdited]);

  const handleQtyChange = (val: string) => {
    setQuantity(val);
    const q = Number(val);
    const u = Number(unitCost);
    if (Number.isFinite(q) && q > 0 && Number.isFinite(u) && u >= 0) {
      setTotalCost((q * u).toFixed(2));
    }
  };

  const handleUnitCostChange = (val: string) => {
    setUnitCost(val);
    const q = Number(quantity);
    const u = Number(val);
    if (Number.isFinite(q) && q > 0 && Number.isFinite(u) && u >= 0) {
      setTotalCost((q * u).toFixed(2));
    }
  };

  const handleTotalCostChange = (val: string) => {
    setTotalCost(val);
    const q = Number(quantity);
    const t = Number(val);
    if (Number.isFinite(q) && q > 0 && Number.isFinite(t) && t >= 0) {
      setUnitCost((t / q).toFixed(2));
    }
  };

  const handleCopy = async (text: string, tag: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTag(tag);
      setTimeout(() => setCopiedTag(null), 2000);
    } catch {
      onNotify('Não foi possível copiar para a área de transferência.', true);
    }
  };

  const handleQuickCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supName.trim()) {
      onNotify('Informe o nome do fornecedor.', true);
      return;
    }
    setIsSaving(true);
    try {
      const res = await authorizedFetch('/api/suppliers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: supName,
          cnpj: supCnpj,
          contactName: supContact,
          whatsapp: supWhatsapp,
          email: supEmail,
          category: supCategory,
          paymentTerms: supTerms,
          city: supCity,
        }),
      });
      const created = (await res.json()) as Supplier & { error?: string };
      if (!res.ok) {
        onNotify(created.error || 'Erro ao cadastrar fornecedor.', true);
        return;
      }
      setSupplierId(created.id);
      setPaymentTerms(created.paymentTerms);
      setShowNewSupplier(false);
      setSupName('');
      setSupCnpj('');
      setSupContact('');
      setSupWhatsapp('');
      setSupEmail('');
      onNotify(`Fornecedor "${created.name}" cadastrado e selecionado.`);
    } catch {
      onNotify('Falha de rede ao cadastrar fornecedor.', true);
    } finally {
      setIsSaving(false);
    }
  };

  const persistOrder = async (
    targetStatus: PurchaseOrderStatus,
    nextStep?: 1 | 2 | 3,
    closeAfter = false
  ): Promise<PurchaseOrder | null> => {
    if (!item && !activeOrder) {
      onNotify('Insumo não localizado.', true);
      return null;
    }
    if (!supplierId) {
      onNotify('Selecione ou cadastre um fornecedor antes de continuar.', true);
      return null;
    }
    if (!Number.isFinite(numQty) || numQty <= 0) {
      onNotify('Informe uma quantidade válida maior que zero.', true);
      return null;
    }

    setIsSaving(true);
    try {
      const payload = {
        itemId: activeOrder?.itemId || item?.id,
        supplierId,
        quantity: numQty,
        unitCost: numUnitCost,
        paymentTerms,
        quoteNotes,
        buyerName,
        buyerContact,
        deliveryLocation,
        status: targetStatus,
      };

      const res = activeOrder
        ? await authorizedFetch(`/api/purchase-orders/${activeOrder.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          })
        : await authorizedFetch('/api/purchase-orders', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });

      const saved = (await res.json()) as PurchaseOrder & { error?: string };
      if (!res.ok) {
        onNotify(saved.error || 'Erro ao salvar processo de compra.', true);
        return null;
      }

      setActiveOrder(saved);
      if (nextStep) setStep(nextStep);
      if (closeAfter) onClose();
      return saved;
    } catch {
      onNotify('Falha de comunicação ao salvar processo de compra.', true);
      return null;
    } finally {
      setIsSaving(false);
    }
  };

  const handleReceiveOrder = async () => {
    let targetOrder = activeOrder;
    if (!targetOrder) {
      targetOrder = await persistOrder('Ordem Emitida');
    }
    if (!targetOrder) return;

    setIsSaving(true);
    try {
      const res = await authorizedFetch(`/api/purchase-orders/${targetOrder.id}/receive`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Erro ao dar entrada da ordem no estoque.', true);
        return;
      }
      onNotify(
        `${targetOrder.orderNumber} recebida: +${formatNumberBR(targetOrder.quantity, 1)} ${targetOrder.unit} de ${targetOrder.itemName} no estoque.`
      );
      onClose();
    } catch {
      onNotify('Falha de comunicação ao confirmar recebimento.', true);
    } finally {
      setIsSaving(false);
    }
  };

  // Buyer approval message (Step 2)
  const buyerApprovalMessage = useMemo(() => {
    return [
      `Olá ${buyerName || 'Responsável de Compras'}, segue orçamento para aprovação (${activeOrder?.orderNumber || 'Nova Cotação'}):`,
      `• Fazenda: ${state.farmName}`,
      `• Insumo: ${itemName}`,
      `• Quantidade: ${formatNumberBR(numQty, 1)} ${itemUnit}`,
      `• Fornecedor: ${selectedSupplier?.name || activeOrder?.supplierName || '-'}`,
      `• Valor Unitário: ${formatCurrencyBRL(numUnitCost)}/${itemUnit}`,
      `• Valor Total: ${formatCurrencyBRL(numTotalCost)}`,
      `• Pagamento: ${paymentTerms}`,
      `• Entrega: ${deliveryLocation}`,
      `Aguardo confirmação para emissão da Ordem de Compra.`,
    ].join('\n');
  }, [
    buyerName,
    activeOrder?.orderNumber,
    activeOrder?.supplierName,
    state.farmName,
    itemName,
    numQty,
    itemUnit,
    selectedSupplier?.name,
    numUnitCost,
    numTotalCost,
    paymentTerms,
    deliveryLocation,
  ]);

  // Formal OC message (Step 3)
  const ocDocumentMessage = useMemo(() => {
    const ocCode = activeOrder?.orderNumber || 'OC-PENDENTE';
    return [
      `*ORDEM DE COMPRA ${ocCode}* — ${state.farmName}`,
      `Fornecedor: ${selectedSupplier?.name || activeOrder?.supplierName || '-'} (CNPJ: ${selectedSupplier?.cnpj || activeOrder?.supplierCnpj || '-'})`,
      `Produto: ${itemName}`,
      `Quantidade: ${formatNumberBR(numQty, 1)} ${itemUnit}`,
      `Valor Unitário: ${formatCurrencyBRL(numUnitCost)}/${itemUnit}`,
      `Valor Total: ${formatCurrencyBRL(numTotalCost)}`,
      `Condição de Pagamento: ${paymentTerms}`,
      `Local de Entrega: ${deliveryLocation}`,
      `Aprovado por: ${buyerName}`,
      quoteNotes ? `Obs.: ${quoteNotes}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }, [
    activeOrder?.orderNumber,
    activeOrder?.supplierName,
    activeOrder?.supplierCnpj,
    state.farmName,
    selectedSupplier?.name,
    selectedSupplier?.cnpj,
    itemName,
    numQty,
    itemUnit,
    numUnitCost,
    numTotalCost,
    paymentTerms,
    deliveryLocation,
    buyerName,
    quoteNotes,
  ]);

  const buyerIsEmail = buyerContact.includes('@');
  const isReceived = activeOrder?.status === 'Recebida';
  const isIssued = activeOrder?.status === 'Ordem Emitida' || isReceived;

  return (
    <div className="fixed inset-0 z-50 bg-neutral-950/45 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div className="bg-white border border-neutral-200 rounded-xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-neutral-200 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h3 className="text-base font-semibold text-neutral-900 truncate">
                Processo de Compra e Reposição
              </h3>
              {activeOrder && (
                <span className="font-mono text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                  {activeOrder.orderNumber}
                </span>
              )}
            </div>
            <p className="text-xs text-neutral-500 mt-0.5 truncate">
              {itemName}
              {item ? (
                <>
                  {' '}
                  · Saldo atual:{' '}
                  <span className="font-mono tabular-nums">
                    {formatNumberBR(item.stock, 1)} {item.unit}
                  </span>{' '}
                  (Mín:{' '}
                  <span className="font-mono tabular-nums">
                    {formatNumberBR(item.minStock, 0)} {item.unit}
                  </span>
                  )
                </>
              ) : null}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-neutral-400 hover:text-neutral-700 rounded-lg cursor-pointer shrink-0"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3-Step Horizontal Stepper */}
        <div className="grid grid-cols-3 border-b border-neutral-200 bg-neutral-50/70 shrink-0">
          {[
            { num: 1 as const, label: '1. Orçamento & Contato', icon: MessageCircle },
            { num: 2 as const, label: '2. Responsável da Compra', icon: UserCheck },
            { num: 3 as const, label: '3. Ordem de Compra', icon: FileText },
          ].map((tab) => {
            const Icon = tab.icon;
            const isCurrent = step === tab.num;
            const isDone = step > tab.num || isReceived;
            const canClick =
              tab.num === 1 ||
              (tab.num === 2 && (activeOrder !== null || step >= 2)) ||
              (tab.num === 3 && (activeOrder !== null || step >= 3));
            return (
              <button
                key={tab.num}
                type="button"
                disabled={!canClick}
                onClick={() => canClick && setStep(tab.num)}
                className={`px-4 py-3 text-xs font-medium flex items-center justify-center gap-2 border-b-2 transition-colors cursor-pointer disabled:cursor-default ${
                  isCurrent
                    ? 'border-emerald-700 text-emerald-900 bg-white'
                    : isDone
                    ? 'border-transparent text-emerald-700 hover:bg-neutral-100/70'
                    : 'border-transparent text-neutral-500'
                }`}
              >
                {isDone && !isCurrent ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                ) : (
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {step === 1 && (
            <>
              {/* Supplier Picker & Inline Add */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-neutral-800">
                    Fornecedor para Cotação
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowNewSupplier((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-800 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {showNewSupplier ? 'Fechar Cadastro Rápido' : 'Cadastrar Novo Fornecedor'}
                  </button>
                </div>

                {showNewSupplier ? (
                  <form
                    onSubmit={handleQuickCreateSupplier}
                    className="p-4 rounded-lg border border-emerald-200 bg-emerald-50/40 space-y-3"
                  >
                    <p className="text-xs font-semibold text-emerald-900">
                      Cadastro Rápido de Fornecedor
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        required
                        value={supName}
                        onChange={(e) => setSupName(e.target.value)}
                        placeholder="Razão Social / Nome *"
                        className="px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
                      />
                      <input
                        type="text"
                        value={supCnpj}
                        onChange={(e) => setSupCnpj(e.target.value)}
                        placeholder="CNPJ (ex.: 14.820.391/0001-42)"
                        className="px-3 py-2 text-xs font-mono bg-white border border-neutral-300 rounded-lg"
                      />
                      <input
                        type="text"
                        value={supContact}
                        onChange={(e) => setSupContact(e.target.value)}
                        placeholder="Nome do Vendedor / Contato"
                        className="px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
                      />
                      <input
                        type="text"
                        value={supWhatsapp}
                        onChange={(e) => setSupWhatsapp(e.target.value)}
                        placeholder="WhatsApp (DDD + número)"
                        className="px-3 py-2 text-xs font-mono bg-white border border-neutral-300 rounded-lg"
                      />
                      <input
                        type="email"
                        value={supEmail}
                        onChange={(e) => setSupEmail(e.target.value)}
                        placeholder="E-mail comercial"
                        className="px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
                      />
                      <select
                        value={supCategory}
                        onChange={(e) => setSupCategory(e.target.value as SupplierCategory)}
                        className="px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
                      >
                        <option value="Defensivos">Defensivos</option>
                        <option value="Fertilizantes">Fertilizantes</option>
                        <option value="Sementes">Sementes</option>
                        <option value="Combustível">Combustível</option>
                        <option value="Geral">Geral</option>
                      </select>
                      <input
                        type="text"
                        value={supTerms}
                        onChange={(e) => setSupTerms(e.target.value)}
                        placeholder="Condição padrão (ex.: 28/56 dias)"
                        className="px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
                      />
                      <input
                        type="text"
                        value={supCity}
                        onChange={(e) => setSupCity(e.target.value)}
                        placeholder="Cidade / UF"
                        className="px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowNewSupplier(false)}
                        className="px-3 py-1.5 text-xs text-neutral-700 hover:bg-neutral-100 rounded-lg cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={isSaving}
                        className="px-3.5 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                      >
                        Salvar Fornecedor
                      </button>
                    </div>
                  </form>
                ) : (
                  <select
                    value={supplierId}
                    onChange={(e) => setSupplierId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                  >
                    {sortedSuppliers.length === 0 ? (
                      <option value="">Nenhum fornecedor cadastrado</option>
                    ) : (
                      sortedSuppliers.map((sup) => (
                        <option key={sup.id} value={sup.id}>
                          {sup.name} ({sup.category}) · {sup.contactName}
                        </option>
                      ))
                    )}
                  </select>
                )}

                {selectedSupplier && (
                  <div className="px-3.5 py-2.5 rounded-lg bg-neutral-50 border border-neutral-200 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-600">
                    <span>
                      Contato: <strong className="text-neutral-900">{selectedSupplier.contactName}</strong> · CNPJ:{' '}
                      <span className="font-mono">{selectedSupplier.cnpj}</span>
                    </span>
                    <span className="font-mono">
                      {selectedSupplier.whatsapp ? `WA: ${selectedSupplier.whatsapp}` : 'Sem WhatsApp'}{' '}
                      · {selectedSupplier.email || 'Sem e-mail'}
                    </span>
                  </div>
                )}
              </div>

              {/* Quote Quantities & Delivery */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Quantidade Solicitada ({itemUnit})
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    value={quantity}
                    onChange={(e) => handleQtyChange(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Local de Entrega
                  </label>
                  <input
                    type="text"
                    value={deliveryLocation}
                    onChange={(e) => setDeliveryLocation(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                  Observações / Prazo Desejado
                </label>
                <input
                  type="text"
                  value={quoteNotes}
                  onChange={(e) => setQuoteNotes(e.target.value)}
                  placeholder="Ex.: Entrega CIF na fazenda em até 5 dias úteis"
                  className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                />
              </div>

              {/* Communication Preview + Direct WhatsApp / Email triggers */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-neutral-800">
                    Mensagem de Solicitação de Orçamento
                  </label>
                  {quoteMsgEdited && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuoteMsgEdited(false);
                        setQuoteMessageDraft(defaultQuoteMessage);
                      }}
                      className="text-xs text-neutral-500 hover:text-neutral-800 underline cursor-pointer"
                    >
                      Restaurar modelo
                    </button>
                  )}
                </div>
                <textarea
                  rows={6}
                  value={quoteMessageDraft}
                  onChange={(e) => {
                    setQuoteMsgEdited(true);
                    setQuoteMessageDraft(e.target.value);
                  }}
                  className="w-full px-3 py-2.5 text-xs font-mono leading-relaxed bg-neutral-50 border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                />
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <a
                    href={buildWhatsAppUrl(selectedSupplier?.whatsapp, quoteMessageDraft)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Abrir WhatsApp do Fornecedor
                  </a>
                  <a
                    href={buildMailtoUrl(
                      selectedSupplier?.email,
                      `Solicitação de Orçamento · ${itemName} (${state.farmName})`,
                      quoteMessageDraft
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-neutral-800 bg-white border border-neutral-300 hover:bg-neutral-50 rounded-lg transition-colors"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    Enviar por E-mail
                  </a>
                  <button
                    type="button"
                    onClick={() => handleCopy(quoteMessageDraft, 'quote')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-100 rounded-lg transition-colors cursor-pointer"
                  >
                    {copiedTag === 'quote' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                        Copiado
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copiar Mensagem
                      </>
                    )}
                  </button>
                </div>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div className="px-4 py-3 rounded-lg bg-neutral-50 border border-neutral-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <span className="text-neutral-500">Fornecedor cotado: </span>
                  <strong className="text-neutral-900">
                    {selectedSupplier?.name || activeOrder?.supplierName}
                  </strong>
                </div>
                <div className="font-mono tabular-nums text-neutral-700">
                  {formatNumberBR(numQty, 1)} {itemUnit} de {itemName}
                </div>
              </div>

              <div className="p-4 rounded-lg border border-neutral-200 space-y-3">
                <p className="text-xs font-semibold text-neutral-800">
                  Valores Retornados no Orçamento
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Valor Unitário (R$/{itemUnit})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={unitCost}
                      onChange={(e) => handleUnitCostChange(e.target.value)}
                      placeholder="0,00"
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Valor Total Orçado (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={totalCost}
                      onChange={(e) => handleTotalCostChange(e.target.value)}
                      placeholder="0,00"
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Condição de Pagamento
                    </label>
                    <input
                      type="text"
                      value={paymentTerms}
                      onChange={(e) => setPaymentTerms(e.target.value)}
                      placeholder="Ex.: 28/56 dias"
                      className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                    />
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-lg border border-neutral-200 space-y-3">
                <p className="text-xs font-semibold text-neutral-800">
                  Responsável pela Compra / Aprovação
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Nome do Responsável pela Compra
                    </label>
                    <input
                      type="text"
                      value={buyerName}
                      onChange={(e) => setBuyerName(e.target.value)}
                      placeholder="Ex.: Roberto Mendes · Compras"
                      className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      WhatsApp ou E-mail do Responsável
                    </label>
                    <input
                      type="text"
                      value={buyerContact}
                      onChange={(e) => setBuyerContact(e.target.value)}
                      placeholder="Ex.: 66999401200 ou compras@fazenda.com"
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-neutral-50 border border-neutral-200 text-xs font-mono text-neutral-700 whitespace-pre-wrap leading-relaxed">
                  {buyerApprovalMessage}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <a
                    href={buildWhatsAppUrl(
                      buyerIsEmail ? '' : buyerContact,
                      buyerApprovalMessage
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Enviar ao Responsável (WhatsApp)
                  </a>
                  <a
                    href={buildMailtoUrl(
                      buyerIsEmail ? buyerContact : '',
                      `Aprovação de Orçamento · ${itemName} (${formatCurrencyBRL(numTotalCost)})`,
                      buyerApprovalMessage
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-neutral-800 bg-white border border-neutral-300 hover:bg-neutral-50 rounded-lg transition-colors"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    Enviar por E-mail
                  </a>
                  <button
                    type="button"
                    onClick={() => handleCopy(buyerApprovalMessage, 'buyer')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-100 rounded-lg transition-colors cursor-pointer"
                  >
                    {copiedTag === 'buyer' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                        Copiado
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copiar Resumo
                      </>
                    )}
                  </button>
                </div>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              {/* Formal Purchase Order Preview */}
              <div className="border border-neutral-300 rounded-xl overflow-hidden bg-white">
                <div className="px-5 py-4 bg-neutral-50 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                      Ordem de Compra Formal
                    </p>
                    <h4 className="text-lg font-bold font-mono text-neutral-900 mt-0.5">
                      {activeOrder?.orderNumber || 'OC-NOVA'}
                    </h4>
                  </div>
                  <div className="text-right text-xs">
                    <p className="font-semibold text-neutral-900">
                      Situação:{' '}
                      <span
                        className={
                          isReceived
                            ? 'text-emerald-700'
                            : isIssued
                            ? 'text-blue-700'
                            : 'text-amber-700'
                        }
                      >
                        {activeOrder?.status || 'Pronta para Emissão'}
                      </span>
                    </p>
                    {activeOrder?.issuedAt && (
                      <p className="text-neutral-500 font-mono tabular-nums mt-0.5">
                        Emitida em {formatDateTimeBR(activeOrder.issuedAt)}
                      </p>
                    )}
                    {activeOrder?.receivedAt && (
                      <p className="text-emerald-700 font-mono tabular-nums mt-0.5">
                        Recebida em {formatDateTimeBR(activeOrder.receivedAt)}
                      </p>
                    )}
                  </div>
                </div>

                <div className="p-5 space-y-4 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-4 border-b border-neutral-200">
                    <div>
                      <p className="text-neutral-500 uppercase tracking-wide text-[11px] font-medium">
                        Comprador / Entrega
                      </p>
                      <p className="font-semibold text-neutral-900 mt-1">{state.farmName}</p>
                      <p className="text-neutral-600 mt-0.5">Local: {deliveryLocation}</p>
                      <p className="text-neutral-600 mt-0.5">
                        Responsável: <strong className="text-neutral-800">{buyerName}</strong>
                      </p>
                    </div>
                    <div>
                      <p className="text-neutral-500 uppercase tracking-wide text-[11px] font-medium">
                        Fornecedor
                      </p>
                      <p className="font-semibold text-neutral-900 mt-1">
                        {selectedSupplier?.name || activeOrder?.supplierName}
                      </p>
                      <p className="text-neutral-600 font-mono mt-0.5">
                        CNPJ: {selectedSupplier?.cnpj || activeOrder?.supplierCnpj || '-'}
                      </p>
                      <p className="text-neutral-600 mt-0.5">
                        Condição: {paymentTerms}
                      </p>
                    </div>
                  </div>

                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-neutral-200 text-neutral-500">
                        <th className="py-2 font-medium">Insumo</th>
                        <th className="py-2 text-right font-medium">Quantidade</th>
                        <th className="py-2 text-right font-medium">Valor Unitário</th>
                        <th className="py-2 text-right font-medium">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="border-b border-neutral-100 text-sm">
                        <td className="py-3 font-medium text-neutral-900">{itemName}</td>
                        <td className="py-3 text-right font-mono tabular-nums text-neutral-800">
                          {formatNumberBR(numQty, 1)} {itemUnit}
                        </td>
                        <td className="py-3 text-right font-mono tabular-nums text-neutral-800">
                          {formatCurrencyBRL(numUnitCost)}/{itemUnit}
                        </td>
                        <td className="py-3 text-right font-mono font-bold tabular-nums text-neutral-900">
                          {formatCurrencyBRL(numTotalCost)}
                        </td>
                      </tr>
                    </tbody>
                  </table>

                  {quoteNotes && (
                    <p className="text-neutral-600">
                      <span className="font-medium text-neutral-800">Observações: </span>
                      {quoteNotes}
                    </p>
                  )}
                </div>
              </div>

              {/* Send Issued OC via WhatsApp / Email */}
              <div className="flex flex-wrap items-center gap-2.5">
                <a
                  href={buildWhatsAppUrl(
                    selectedSupplier?.whatsapp || activeOrder?.supplierWhatsapp,
                    ocDocumentMessage
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Enviar OC no WhatsApp do Fornecedor
                </a>
                <a
                  href={buildMailtoUrl(
                    selectedSupplier?.email || activeOrder?.supplierEmail,
                    `Ordem de Compra ${activeOrder?.orderNumber || ''} · ${state.farmName}`,
                    ocDocumentMessage
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-neutral-800 bg-white border border-neutral-300 hover:bg-neutral-50 rounded-lg transition-colors"
                >
                  <Mail className="w-3.5 h-3.5" />
                  Enviar OC por E-mail
                </a>
                <button
                  type="button"
                  onClick={() => handleCopy(ocDocumentMessage, 'oc')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-100 rounded-lg transition-colors cursor-pointer"
                >
                  {copiedTag === 'oc' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                      Copiado
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copiar Ordem de Compra
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-neutral-200 bg-neutral-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
          {step === 1 && (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-200/60 rounded-lg cursor-pointer"
              >
                Cancelar
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={async () => {
                    const saved = await persistOrder('Orçamento', undefined, true);
                    if (saved) {
                      onNotify(`Orçamento ${saved.orderNumber} salvo.`);
                    }
                  }}
                  className="px-3.5 py-2 text-xs font-medium text-neutral-800 bg-white border border-neutral-300 hover:bg-neutral-100 rounded-lg cursor-pointer"
                >
                  Salvar Orçamento
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={async () => {
                    const saved = await persistOrder('Aguardando Responsável', 2);
                    if (saved) {
                      onNotify(`Orçamento ${saved.orderNumber} encaminhado ao responsável da compra.`);
                    }
                  }}
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {isSaving ? 'Salvando...' : 'Enviar para Responsável da Compra →'}
                </button>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-200/60 rounded-lg cursor-pointer"
              >
                ← Voltar ao Orçamento
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={async () => {
                    const saved = await persistOrder('Aguardando Responsável', undefined, true);
                    if (saved) {
                      onNotify(`${saved.orderNumber} salva aguardando aprovação de ${buyerName}.`);
                    }
                  }}
                  className="px-3.5 py-2 text-xs font-medium text-neutral-800 bg-white border border-neutral-300 hover:bg-neutral-100 rounded-lg cursor-pointer"
                >
                  Salvar Aguardando Aprovação
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={async () => {
                    const saved = await persistOrder('Aguardando Responsável', 3);
                    if (saved) {
                      onNotify(`Orçamento validado. Elabore e emita a ${saved.orderNumber}.`);
                    }
                  }}
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {isSaving ? 'Salvando...' : 'Elaborar Ordem de Compra →'}
                </button>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              {!isReceived ? (
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-200/60 rounded-lg cursor-pointer"
                >
                  ← Editar Responsável / Valores
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="w-4 h-4" />
                  Mercadoria já recebida no estoque
                </span>
              )}

              <div className="flex items-center gap-2">
                {!isIssued && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={async () => {
                      const saved = await persistOrder('Ordem Emitida');
                      if (saved) {
                        onNotify(`Ordem de Compra ${saved.orderNumber} emitida com sucesso.`);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-neutral-900 bg-white border border-neutral-300 hover:bg-neutral-100 rounded-lg cursor-pointer"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    Emitir Ordem de Compra
                  </button>
                )}

                {!isReceived ? (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleReceiveOrder}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg cursor-pointer"
                  >
                    <PackageCheck className="w-3.5 h-3.5" />
                    {isSaving ? 'Processando...' : 'Confirmar Recebimento no Estoque'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-medium text-white bg-neutral-900 hover:bg-neutral-800 rounded-lg cursor-pointer"
                  >
                    Fechar
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
