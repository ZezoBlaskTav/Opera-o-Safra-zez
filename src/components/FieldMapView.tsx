import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Grid3X3,
  Layers,
  MapPin,
  PenTool,
  Pencil,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type {
  CropType,
  FarmState,
  FieldPlot,
  GeoPoint,
  PlotStatus,
  PlotZone,
} from '../types/agro';
import {
  calculateGeoPolygonAreaHa,
  formatCurrencyBRL,
  formatDateTimeBR,
  formatNumberBR,
  generateVariableRateZones,
  geoPointsToSvg,
  getGeoPolygonCentroid,
  svgPointsToGeo,
} from '../utils/geometry';
import {
  RealFarmMap,
  type MapLayerMode,
  type RealMapTypeId,
} from './RealFarmMap';
import { authorizedFetch } from '../firebase';
import type { FarmPermissions } from '../utils/permissions';

interface FieldMapViewProps {
  state: FarmState;
  permissions: FarmPermissions;
  initialSelectedPlotId?: string | null;
  mapsApiKey?: string;
  mapsConfigReady?: boolean;
  onNotify: (msg: string, isError?: boolean) => void;
}

const MAP_TYPE_LABELS: Array<{ id: RealMapTypeId; label: string }> = [
  { id: 'hybrid', label: 'Satélite + Ruas' },
  { id: 'satellite', label: 'Satélite Puro' },
  { id: 'terrain', label: 'Relevo' },
  { id: 'roadmap', label: 'Mapa' },
];

export const FieldMapView: React.FC<FieldMapViewProps> = ({
  state,
  permissions,
  initialSelectedPlotId,
  mapsApiKey: externalApiKey,
  mapsConfigReady: externalConfigReady,
  onNotify,
}) => {
  const { canManagePlots, canLogApplications } = permissions;
  const [localMapsApiKey, setLocalMapsApiKey] = useState<string>(
    import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ''
  );
  const [localConfigReady, setLocalConfigReady] = useState<boolean>(
    Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY)
  );

  const mapsApiKey = externalApiKey !== undefined ? externalApiKey : localMapsApiKey;
  const mapsConfigReady =
    externalConfigReady !== undefined ? externalConfigReady : localConfigReady;

  useEffect(() => {
    if (externalConfigReady !== undefined || mapsConfigReady) return;
    let active = true;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2500);
    authorizedFetch('/api/maps-config', { signal: ctrl.signal })
      .then((r) => r.json())
      .then((d: { apiKey?: string }) => {
        if (active && d.apiKey) {
          setLocalMapsApiKey(d.apiKey);
        }
      })
      .catch(() => {
        // Handled cleanly by instant vector map fallback
      })
      .finally(() => {
        clearTimeout(timer);
        if (active) setLocalConfigReady(true);
      });
    return () => {
      active = false;
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [externalConfigReady, mapsConfigReady]);

  const [selectedPlotId, setSelectedPlotId] = useState<string | null>(
    initialSelectedPlotId || state.plots[0]?.id || null
  );
  const [focusTrigger, setFocusTrigger] = useState(0);
  const [layerMode, setLayerMode] = useState<MapLayerMode>('crop');
  const [mapType, setMapType] = useState<RealMapTypeId>('hybrid');

  // Drawing polygon state (real GeoPoints)
  const [isDrawing, setIsDrawing] = useState(false);
  const [draftGeoPoints, setDraftGeoPoints] = useState<GeoPoint[]>([]);
  const [showNewPlotModal, setShowNewPlotModal] = useState(false);
  const [newPlotName, setNewPlotName] = useState('');
  const [newPlotCode, setNewPlotCode] = useState('');
  const [newPlotCrop, setNewPlotCrop] = useState<CropType>('Soja');
  const [newPlotVariety, setNewPlotVariety] = useState('');
  const [newPlotPh, setNewPlotPh] = useState('6.0');
  const [newPlotTarget, setNewPlotTarget] = useState('72');

  // Vertex editing state for existing plot
  const [editingPlotId, setEditingPlotId] = useState<string | null>(null);
  const [editedGeoPoints, setEditedGeoPoints] = useState<GeoPoint[]>([]);
  const editingPlotIdRef = useRef<string | null>(null);
  editingPlotIdRef.current = editingPlotId;

  const handleSelectPlotFromMap = useCallback((plotId: string) => {
    if (!editingPlotIdRef.current) {
      setSelectedPlotId(plotId);
    }
  }, []);

  // Metadata editing modal state for existing plot
  const [showEditMetaModal, setShowEditMetaModal] = useState(false);
  const [metaCode, setMetaCode] = useState('');
  const [metaName, setMetaName] = useState('');
  const [metaCrop, setMetaCrop] = useState<CropType>('Soja');
  const [metaVariety, setMetaVariety] = useState('');
  const [metaStatus, setMetaStatus] = useState<PlotStatus>('Em Cultivo');
  const [metaPh, setMetaPh] = useState('6.0');
  const [metaMoisture, setMetaMoisture] = useState('18.0');
  const [metaTarget, setMetaTarget] = useState('70');
  const [metaNotes, setMetaNotes] = useState('');

  // Application form state
  const applicableItems = useMemo(
    () => state.inventory.filter((i) => i.category !== 'Combustível'),
    [state.inventory]
  );
  const [appItemId, setAppItemId] = useState<string>(applicableItems[0]?.id || '');
  const [appDose, setAppDose] = useState<string>('2.5');
  const [appUseVra, setAppUseVra] = useState<boolean>(true);
  const [appMachineId, setAppMachineId] = useState<string>(state.machines[0]?.id || '');
  const [appOperator, setAppOperator] = useState<string>(
    state.machines[0]?.operator || 'Carlos Eduardo'
  );
  const [appHours, setAppHours] = useState<string>('3.5');
  const [appNotes, setAppNotes] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const selectedPlot: FieldPlot | undefined = useMemo(
    () => state.plots.find((p) => p.id === selectedPlotId) || state.plots[0],
    [state.plots, selectedPlotId]
  );

  const selectedItem = useMemo(
    () => state.inventory.find((i) => i.id === appItemId) || applicableItems[0],
    [state.inventory, applicableItems, appItemId]
  );

  const draftAreaHa = useMemo(
    () => calculateGeoPolygonAreaHa(draftGeoPoints),
    [draftGeoPoints]
  );

  const editedAreaHa = useMemo(
    () => calculateGeoPolygonAreaHa(editedGeoPoints),
    [editedGeoPoints]
  );

  const selectedPlotGeo = useMemo(() => {
    if (!selectedPlot) return [];
    return selectedPlot.geoPolygon && selectedPlot.geoPolygon.length >= 3
      ? selectedPlot.geoPolygon
      : svgPointsToGeo(selectedPlot.polygon);
  }, [selectedPlot]);

  const selectedPlotCentroid = useMemo(
    () => getGeoPolygonCentroid(selectedPlotGeo),
    [selectedPlotGeo]
  );

  const applicationsByPlot = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const app of state.applications) {
      counts[app.plotId] = (counts[app.plotId] || 0) + 1;
    }
    return counts;
  }, [state.applications]);

  const activeMachinesByPlot = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const m of state.machines) {
      if (m.assignedPlotId && m.status === 'Em Operação') {
        counts[m.assignedPlotId] = (counts[m.assignedPlotId] || 0) + 1;
      }
    }
    return counts;
  }, [state.machines]);

  // Calculate total required input based on uniform or VRA zones
  const applicationCalc = useMemo(() => {
    if (!selectedPlot || !selectedItem) {
      return { totalQty: 0, totalCost: 0, zoneBreakdown: undefined, insufficient: false };
    }
    const baseDose = Math.max(0, Number(appDose) || 0);
    const hasZones = selectedPlot.zones.length > 0 && appUseVra;

    if (hasZones) {
      const breakdown = selectedPlot.zones.map((z) => {
        const zoneDose = Math.round(baseDose * z.rateMultiplier * 100) / 100;
        const quantity = Math.round(zoneDose * z.areaHa * 100) / 100;
        return {
          zoneName: z.name,
          rateMultiplier: z.rateMultiplier,
          dosePerHa: zoneDose,
          areaHa: z.areaHa,
          quantity,
        };
      });
      const totalQty =
        Math.round(breakdown.reduce((sum, b) => sum + b.quantity, 0) * 100) / 100;
      return {
        totalQty,
        totalCost: totalQty * selectedItem.unitCost,
        zoneBreakdown: breakdown,
        insufficient: totalQty > selectedItem.stock,
      };
    }

    const totalQty = Math.round(baseDose * selectedPlot.areaHa * 100) / 100;
    return {
      totalQty,
      totalCost: totalQty * selectedItem.unitCost,
      zoneBreakdown: undefined,
      insufficient: totalQty > selectedItem.stock,
    };
  }, [selectedPlot, selectedItem, appDose, appUseVra]);

  const plotApplications = useMemo(() => {
    if (!selectedPlot) return [];
    return state.applications.filter((a) => a.plotId === selectedPlot.id);
  }, [state.applications, selectedPlot]);

  // Drawing handlers
  const startDrawing = () => {
    setEditingPlotId(null);
    setEditedGeoPoints([]);
    setIsDrawing(true);
    setDraftGeoPoints([]);
    setNewPlotCode(`T-${String(state.plots.length + 1).padStart(2, '0')}`);
    setNewPlotName('');
  };

  const cancelDrawing = () => {
    setIsDrawing(false);
    setDraftGeoPoints([]);
  };

  const finishDrawing = useCallback(() => {
    if (draftGeoPoints.length < 3) {
      onNotify('Marque pelo menos 3 vértices no mapa para formar uma área.', true);
      return;
    }
    setShowNewPlotModal(true);
  }, [draftGeoPoints.length, onNotify]);

  const handleSaveNewPlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlotName.trim() || draftGeoPoints.length < 3) return;
    setIsSubmitting(true);
    try {
      const areaHa = Math.max(0.1, calculateGeoPolygonAreaHa(draftGeoPoints));
      const res = await authorizedFetch('/api/plots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: newPlotCode.trim() || `T-${state.plots.length + 1}`,
          name: newPlotName.trim(),
          crop: newPlotCrop,
          variety: newPlotVariety.trim() || 'Cultivar Regional',
          areaHa,
          geoPolygon: draftGeoPoints,
          polygon: geoPointsToSvg(draftGeoPoints),
          soilPh: Number(newPlotPh || 6.0),
          targetYieldScHa: Number(newPlotTarget || 70),
          status: 'Preparo',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Erro ao salvar talhão.', true);
        return;
      }
      onNotify(
        `Talhão "${data.name}" (${formatNumberBR(data.areaHa, 1)} ha) mapeado com coordenadas reais.`
      );
      setSelectedPlotId(data.id);
      setFocusTrigger((n) => n + 1);
      setShowNewPlotModal(false);
      setIsDrawing(false);
      setDraftGeoPoints([]);
    } catch {
      onNotify('Erro ao comunicar com o servidor.', true);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Existing plot vertex editing handlers
  const startEditingVertices = (plot: FieldPlot) => {
    setIsDrawing(false);
    setDraftGeoPoints([]);
    const geo =
      plot.geoPolygon && plot.geoPolygon.length >= 3
        ? plot.geoPolygon
        : svgPointsToGeo(plot.polygon);
    setSelectedPlotId(plot.id);
    setEditingPlotId(plot.id);
    setEditedGeoPoints(geo);
    setFocusTrigger((n) => n + 1);
  };

  const cancelEditingVertices = () => {
    setEditingPlotId(null);
    setEditedGeoPoints([]);
  };

  const saveEditedVertices = async () => {
    if (!editingPlotId || editedGeoPoints.length < 3) {
      onNotify('Um talhão precisa ter pelo menos 3 vértices.', true);
      return;
    }
    setIsSubmitting(true);
    try {
      const areaHa = Math.max(0.1, calculateGeoPolygonAreaHa(editedGeoPoints));
      const res = await authorizedFetch(`/api/plots/${editingPlotId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          geoPolygon: editedGeoPoints,
          areaHa,
        }),
      });
      const updated = await res.json();
      if (!res.ok) {
        onNotify(updated.error || 'Erro ao atualizar limites do talhão.', true);
        return;
      }
      onNotify(
        `Limites de ${updated.code} salvos (${formatNumberBR(updated.areaHa, 1)} ha).`
      );
      setEditingPlotId(null);
      setEditedGeoPoints([]);
    } catch {
      onNotify('Falha ao salvar novos vértices no servidor.', true);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Existing plot metadata modal handlers
  const openEditMetadata = (plot: FieldPlot) => {
    setMetaCode(plot.code);
    setMetaName(plot.name);
    setMetaCrop(plot.crop);
    setMetaVariety(plot.variety);
    setMetaStatus(plot.status);
    setMetaPh(String(plot.soilPh));
    setMetaMoisture(String(plot.moisturePct));
    setMetaTarget(String(plot.targetYieldScHa));
    setMetaNotes(plot.notes || '');
    setShowEditMetaModal(true);
  };

  const handleSaveMetadata = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlot || !metaName.trim()) return;
    setIsSubmitting(true);
    try {
      const res = await authorizedFetch(`/api/plots/${selectedPlot.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: metaCode.trim() || selectedPlot.code,
          name: metaName.trim(),
          crop: metaCrop,
          variety: metaVariety.trim() || 'Cultivar Regional',
          status: metaStatus,
          soilPh: Number(metaPh || 6.0),
          moisturePct: Number(metaMoisture || 18.0),
          targetYieldScHa: Number(metaTarget || 70),
          notes: metaNotes.trim() || undefined,
        }),
      });
      const updated = await res.json();
      if (!res.ok) {
        onNotify(updated.error || 'Erro ao atualizar dados do talhão.', true);
        return;
      }
      onNotify(`Dados de ${updated.code} — ${updated.name} atualizados.`);
      setShowEditMetaModal(false);
    } catch {
      onNotify('Falha de rede ao salvar metadados.', true);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleVraZones = async (plot: FieldPlot) => {
    const hasZones = plot.zones.length > 0;
    const geo =
      plot.geoPolygon && plot.geoPolygon.length >= 3
        ? plot.geoPolygon
        : svgPointsToGeo(plot.polygon);
    const nextZones: PlotZone[] = hasZones
      ? []
      : generateVariableRateZones(plot.id, plot.polygon, plot.areaHa, geo);

    try {
      const res = await authorizedFetch(`/api/plots/${plot.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ zones: nextZones }),
      });
      if (!res.ok) {
        onNotify('Não foi possível atualizar as zonas de prescrição.', true);
        return;
      }
      if (!hasZones) {
        setLayerMode('vra');
        onNotify(`Grade VRA (3 zonas georreferenciadas) gerada para ${plot.code}.`);
      } else {
        onNotify(`Zonas VRA removidas de ${plot.code}.`);
      }
    } catch {
      onNotify('Erro de rede ao atualizar zonas.', true);
    }
  };

  const handleDeletePlot = async (plot: FieldPlot) => {
    try {
      const res = await authorizedFetch(`/api/plots/${plot.id}`, { method: 'DELETE' });
      if (!res.ok) {
        onNotify('Não foi possível remover este talhão.', true);
        return;
      }
      onNotify(`Talhão "${plot.name}" removido do mapa.`);
      if (editingPlotId === plot.id) {
        cancelEditingVertices();
      }
      const remaining = state.plots.filter((p) => p.id !== plot.id);
      setSelectedPlotId(remaining[0]?.id || null);
    } catch {
      onNotify('Erro ao excluir talhão.', true);
    }
  };

  const handleApplyInput = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlot || !selectedItem) return;
    if (applicationCalc.totalQty <= 0) {
      onNotify('Informe uma dosagem válida.', true);
      return;
    }
    if (applicationCalc.insufficient) {
      onNotify(
        `Estoque insuficiente de ${selectedItem.name}. Disponível: ${formatNumberBR(selectedItem.stock, 1)} ${selectedItem.unit}.`,
        true
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await authorizedFetch('/api/applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plotId: selectedPlot.id,
          areaAppliedHa: selectedPlot.areaHa,
          itemId: selectedItem.id,
          dosePerHa: Number(appDose),
          totalQuantity: applicationCalc.totalQty,
          machineId: appMachineId || undefined,
          operator: appOperator,
          estimatedHours: Number(appHours || 0),
          status: 'Concluída',
          useVariableRate: Boolean(applicationCalc.zoneBreakdown),
          zoneBreakdown: applicationCalc.zoneBreakdown,
          notes: appNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify(data.error || 'Falha ao registrar aplicação.', true);
        return;
      }
      onNotify(
        `Aplicação de ${formatNumberBR(data.totalQuantity, 1)} ${data.unit} de ${data.itemName} em ${selectedPlot.code} concluída e baixada do estoque.`
      );
      setAppNotes('');
    } catch {
      onNotify('Falha de conexão ao executar aplicação.', true);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Map Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-neutral-200 rounded-xl px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Layer Mode Tabs */}
          <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-lg">
            <button
              onClick={() => setLayerMode('crop')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                layerMode === 'crop'
                  ? 'bg-white text-neutral-900 shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              Por Cultura
            </button>
            <button
              onClick={() => setLayerMode('vra')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                layerMode === 'vra'
                  ? 'bg-white text-neutral-900 shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              Zonas (VRA)
            </button>
            <button
              onClick={() => setLayerMode('applications')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                layerMode === 'applications'
                  ? 'bg-white text-neutral-900 shadow-xs'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              Intensidade Aplicada
            </button>
          </div>

          {/* Satellite / Map Base Selector */}
          <div className="flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-neutral-500 hidden sm:block" />
            <select
              value={mapType}
              onChange={(e) => setMapType(e.target.value as RealMapTypeId)}
              aria-label="Tipo de visualização do mapa"
              className="px-2.5 py-1.5 text-xs font-medium bg-white border border-neutral-300 rounded-lg text-neutral-800 cursor-pointer"
            >
              {MAP_TYPE_LABELS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Drawing / Vertex Editing Controls */}
        {canManagePlots && (
          <div className="flex flex-wrap items-center gap-2">
            {editingPlotId ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-mono text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 rounded-md tabular-nums">
                  Nova área: {formatNumberBR(editedAreaHa, 1)} ha ({editedGeoPoints.length} vértices)
                </span>
                <button
                  onClick={saveEditedVertices}
                  disabled={isSubmitting || editedGeoPoints.length < 3}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 rounded-lg cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  {isSubmitting ? 'Salvando...' : 'Salvar Limites'}
                </button>
                <button
                  onClick={cancelEditingVertices}
                  className="px-2.5 py-1.5 text-xs font-medium text-neutral-600 hover:text-neutral-900 cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            ) : isDrawing ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-mono text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 rounded-md tabular-nums">
                  {draftGeoPoints.length} vértices · {formatNumberBR(draftAreaHa, 1)} ha
                </span>
                <button
                  onClick={() => setDraftGeoPoints((p) => p.slice(0, -1))}
                  disabled={draftGeoPoints.length === 0}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-neutral-700 border border-neutral-300 rounded-lg hover:bg-neutral-100 disabled:opacity-40 cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  Desfazer
                </button>
                <button
                  onClick={finishDrawing}
                  disabled={draftGeoPoints.length < 3}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 rounded-lg cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Concluir Área
                </button>
                <button
                  onClick={cancelDrawing}
                  className="px-2.5 py-1.5 text-xs font-medium text-neutral-600 hover:text-neutral-900 cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            ) : (
              <>
                {selectedPlot && (
                  <button
                    onClick={() => startEditingVertices(selectedPlot)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-neutral-800 bg-white border border-neutral-300 hover:bg-neutral-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Editar Limites ({selectedPlot.code})
                  </button>
                )}
                <button
                  onClick={startDrawing}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <PenTool className="w-3.5 h-3.5" />
                  Desenhar Novo Talhão
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Split Map Canvas + Contextual Agronomic Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Real Google Maps Spatial Editor */}
        <div className="xl:col-span-8 bg-white border border-neutral-200 rounded-xl overflow-hidden">
          {isDrawing && (
            <div className="px-4 py-2 bg-emerald-50 border-b border-emerald-200 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
              <span>
                Clique diretamente sobre o satélite para marcar os cantos do talhão. Clique no ponto verde inicial, dê duplo clique ou clique em{' '}
                <strong>Concluir Área</strong>.
              </span>
              <span className="font-mono tabular-nums">Cálculo geodésico real (ha)</span>
            </div>
          )}

          {editingPlotId && (
            <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
              <span>
                Arraste os vértices brancos para ajustar o contorno real ou os pontos semitransparentes para inserir novos cantos. Botão direito remove um vértice.
              </span>
              <span className="font-mono tabular-nums">Área em tempo real</span>
            </div>
          )}

          <RealFarmMap
            apiKey={mapsApiKey}
            mapsConfigReady={mapsConfigReady}
            plots={state.plots}
            selectedPlotId={selectedPlot?.id || null}
            onSelectPlot={handleSelectPlotFromMap}
            layerMode={layerMode}
            mapType={mapType}
            applicationsByPlot={applicationsByPlot}
            activeMachinesByPlot={activeMachinesByPlot}
            isDrawing={isDrawing}
            draftPoints={draftGeoPoints}
            onChangeDraftPoints={setDraftGeoPoints}
            onFinishDrawing={finishDrawing}
            editingPlotId={editingPlotId}
            editedPoints={editedGeoPoints}
            onChangeEditedPoints={setEditedGeoPoints}
            focusTrigger={focusTrigger}
            onNotify={onNotify}
          />

          {/* Plot Quick Selector Bar */}
          <div className="px-4 py-3 border-t border-neutral-200 flex items-center justify-between gap-4 overflow-x-auto">
            <div className="flex items-center gap-2">
              {state.plots.map((p) => (
                <button
                  key={p.id}
                  disabled={Boolean(editingPlotId && editingPlotId !== p.id)}
                  onClick={() => {
                    setSelectedPlotId(p.id);
                    setFocusTrigger((n) => n + 1);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                    selectedPlot?.id === p.id
                      ? 'bg-neutral-900 text-white border-neutral-900'
                      : 'bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50'
                  }`}
                >
                  {p.code} · {formatNumberBR(p.areaHa, 1)} ha
                </button>
              ))}
            </div>
            <span className="text-xs text-neutral-500 font-mono tabular-nums shrink-0">
              Total: {formatNumberBR(state.plots.reduce((s, p) => s + p.areaHa, 0), 1)} ha
            </span>
          </div>
        </div>

        {/* Right Contextual Inspector & Direct Input Application */}
        <div className="xl:col-span-4 space-y-4">
          {selectedPlot ? (
            <div className="bg-white border border-neutral-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-neutral-200 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-mono text-neutral-500">
                    {selectedPlot.code} · {selectedPlot.status}
                  </p>
                  <h3 className="text-base font-semibold text-neutral-900 mt-0.5 truncate">
                    {selectedPlot.name}
                  </h3>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    {selectedPlot.crop} ({selectedPlot.variety})
                  </p>
                  <p className="text-[11px] font-mono text-neutral-400 mt-1 flex items-center gap-1 tabular-nums">
                    <MapPin className="w-3 h-3 shrink-0" />
                    {selectedPlotCentroid.lat.toFixed(5)}, {selectedPlotCentroid.lng.toFixed(5)}
                  </p>
                </div>
                {canManagePlots && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => openEditMetadata(selectedPlot)}
                      title="Editar dados agronômicos do talhão"
                      className="p-1.5 text-neutral-500 hover:text-neutral-900 border border-neutral-200 hover:bg-neutral-100 rounded-lg transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDeletePlot(selectedPlot)}
                      title="Remover talhão do mapa"
                      className="p-1.5 text-neutral-400 hover:text-red-600 border border-neutral-200 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {/* Plot Agronomic Specs */}
              <div className="grid grid-cols-3 border-b border-neutral-200 divide-x divide-neutral-200 text-center">
                <div className="py-3 px-2">
                  <p className="text-[11px] text-neutral-500">Área Real</p>
                  <p className="text-sm font-mono font-semibold text-neutral-900 tabular-nums mt-0.5">
                    {formatNumberBR(selectedPlot.areaHa, 1)} ha
                  </p>
                </div>
                <div className="py-3 px-2">
                  <p className="text-[11px] text-neutral-500">pH Solo</p>
                  <p className="text-sm font-mono font-semibold text-neutral-900 tabular-nums mt-0.5">
                    {formatNumberBR(selectedPlot.soilPh, 1)}
                  </p>
                </div>
                <div className="py-3 px-2">
                  <p className="text-[11px] text-neutral-500">Meta Safra</p>
                  <p className="text-sm font-mono font-semibold text-neutral-900 tabular-nums mt-0.5">
                    {selectedPlot.targetYieldScHa} sc/ha
                  </p>
                </div>
              </div>

              {/* VRA Zone Manager */}
              <div className="px-5 py-3.5 border-b border-neutral-200 bg-neutral-50/60 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-neutral-800 flex items-center gap-1.5">
                    <Grid3X3 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    Mapa de Prescrição (VRA)
                  </p>
                  <p className="text-[11px] text-neutral-500 mt-0.5">
                    {selectedPlot.zones.length > 0
                      ? `${selectedPlot.zones.length} zonas georreferenciadas ativas`
                      : 'Aplicação uniforme (sem sub-zonas)'}
                  </p>
                </div>
                {canManagePlots && (
                  <button
                    type="button"
                    onClick={() => handleToggleVraZones(selectedPlot)}
                    className="px-3 py-1.5 text-xs font-medium text-neutral-800 bg-white border border-neutral-300 hover:bg-neutral-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {selectedPlot.zones.length > 0 ? 'Remover VRA' : 'Gerar Grade VRA'}
                  </button>
                )}
              </div>

              {/* Direct Application Execution Form */}
              {canLogApplications ? (
              <form onSubmit={handleApplyInput} className="p-5 space-y-3.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-neutral-900">
                    Aplicar Insumo nesta Área
                  </h4>
                  {selectedPlot.lastApplication && (
                    <span className="text-[11px] text-neutral-500 truncate max-w-[170px]">
                      Últ.: {selectedPlot.lastApplication}
                    </span>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">
                    Insumo (Saldo em Tempo Real)
                  </label>
                  <select
                    value={selectedItem?.id || ''}
                    onChange={(e) => setAppItemId(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
                  >
                    {applicableItems.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} · {formatNumberBR(item.stock, 1)} {item.unit} disp.
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Dose Base ({selectedItem?.unit || 'L'}/ha)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0.1"
                      required
                      value={appDose}
                      onChange={(e) => setAppDose(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono bg-white border border-neutral-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Horas Máquina (h)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={appHours}
                      onChange={(e) => setAppHours(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono bg-white border border-neutral-300 rounded-lg"
                    />
                  </div>
                </div>

                {selectedPlot.zones.length > 0 && (
                  <label className="flex items-center gap-2 text-xs text-neutral-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={appUseVra}
                      onChange={(e) => setAppUseVra(e.target.checked)}
                      className="rounded border-neutral-300 text-emerald-700 focus:ring-emerald-600"
                    />
                    Aplicar ponderado pelas zonas VRA (0,85x / 1,0x / 1,25x)
                  </label>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Maquinário
                    </label>
                    <select
                      value={appMachineId}
                      onChange={(e) => {
                        setAppMachineId(e.target.value);
                        const mac = state.machines.find((m) => m.id === e.target.value);
                        if (mac) setAppOperator(mac.operator);
                      }}
                      className="w-full px-2.5 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
                    >
                      <option value="">Sem máquina</option>
                      {state.machines.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.code} · {m.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Operador
                    </label>
                    <input
                      type="text"
                      value={appOperator}
                      onChange={(e) => setAppOperator(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs bg-white border border-neutral-300 rounded-lg"
                    />
                  </div>
                </div>

                {/* Live Stock Check Box */}
                <div
                  className={`p-3 rounded-lg border text-xs ${
                    applicationCalc.insufficient
                      ? 'bg-red-50 border-red-200 text-red-900'
                      : 'bg-neutral-50 border-neutral-200 text-neutral-800'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span>Consumo calculado ({formatNumberBR(selectedPlot.areaHa, 1)} ha)</span>
                    <span className="font-mono font-semibold tabular-nums">
                      {formatNumberBR(applicationCalc.totalQty, 1)} {selectedItem?.unit}
                    </span>
                  </div>
                  <div className="flex items-center justify-between mt-1 text-neutral-500">
                    <span>Custo estimado</span>
                    <span className="font-mono tabular-nums">
                      {formatCurrencyBRL(applicationCalc.totalCost)}
                    </span>
                  </div>
                  {applicationCalc.insufficient ? (
                    <p className="mt-2 flex items-center gap-1.5 text-red-700 font-medium">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      Estoque insuficiente ({formatNumberBR(selectedItem?.stock || 0, 1)}{' '}
                      {selectedItem?.unit} disp.)
                    </p>
                  ) : (
                    <p className="mt-2 flex items-center gap-1.5 text-emerald-700 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      Saldo disponível para baixa imediata
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting || applicationCalc.insufficient || !selectedItem}
                  className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 rounded-lg transition-colors cursor-pointer"
                >
                  {isSubmitting
                    ? 'Registrando Aplicação...'
                    : 'Confirmar Aplicação e Baixar Estoque'}
                </button>
              </form>
              ) : (
                <div className="p-5 text-xs text-neutral-500">
                  Modo de consulta: seu perfil ({permissions.effectiveRole}) possui acesso somente para visualização das áreas e histórico de aplicações.
                </div>
              )}

              {/* Recent Plot Applications */}
              {plotApplications.length > 0 && (
                <div className="border-t border-neutral-200 px-5 py-3.5 space-y-2.5">
                  <p className="text-xs font-medium text-neutral-600">
                    Histórico no Talhão ({plotApplications.length})
                  </p>
                  <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                    {plotApplications.slice(0, 4).map((app) => (
                      <div
                        key={app.id}
                        className="flex items-center justify-between text-xs py-1 border-b border-neutral-100 last:border-b-0"
                      >
                        <div className="min-w-0 pr-2">
                          <p className="font-medium text-neutral-800 truncate">{app.itemName}</p>
                          <p className="text-[11px] text-neutral-500 font-mono tabular-nums">
                            {formatDateTimeBR(app.createdAt)} · {app.dosePerHa} {app.unit}/ha
                            {app.useVariableRate ? ' · VRA' : ''}
                          </p>
                        </div>
                        <span className="font-mono font-medium text-neutral-900 tabular-nums shrink-0">
                          {formatNumberBR(app.totalQuantity, 1)} {app.unit}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="bg-white border border-neutral-200 rounded-xl p-8 text-center">
              <Sparkles className="w-6 h-6 text-neutral-400 mx-auto mb-2" />
              <p className="text-sm font-medium text-neutral-800">Nenhum talhão selecionado</p>
              <p className="text-xs text-neutral-500 mt-1">
                Selecione uma área no mapa para visualizar os dados agronômicos.
              </p>
              {canManagePlots && (
                <button
                  onClick={startDrawing}
                  className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Desenhar Talhão
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Save New Plot Modal */}
      {showNewPlotModal && (
        <div className="fixed inset-0 z-50 bg-neutral-950/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-neutral-200 rounded-xl w-full max-w-md overflow-hidden shadow-lg">
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-neutral-900">
                  Salvar Nova Área Mapeada
                </h3>
                <p className="text-xs text-neutral-500 font-mono mt-0.5 tabular-nums">
                  Área geodésica: {formatNumberBR(draftAreaHa, 1)} ha · {draftGeoPoints.length} vértices
                </p>
              </div>
              <button
                onClick={() => setShowNewPlotModal(false)}
                className="p-1.5 text-neutral-400 hover:text-neutral-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveNewPlot} className="p-5 space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Código
                  </label>
                  <input
                    type="text"
                    required
                    value={newPlotCode}
                    onChange={(e) => setNewPlotCode(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Nome do Talhão
                  </label>
                  <input
                    type="text"
                    required
                    value={newPlotName}
                    onChange={(e) => setNewPlotName(e.target.value)}
                    placeholder="Ex.: Talhão Pivô Central"
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Cultura
                  </label>
                  <select
                    value={newPlotCrop}
                    onChange={(e) => setNewPlotCrop(e.target.value as CropType)}
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  >
                    <option value="Soja">Soja</option>
                    <option value="Milho">Milho</option>
                    <option value="Algodão">Algodão</option>
                    <option value="Trigo">Trigo</option>
                    <option value="Café">Café</option>
                    <option value="Pastagem">Pastagem</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Cultivar / Híbrido
                  </label>
                  <input
                    type="text"
                    value={newPlotVariety}
                    onChange={(e) => setNewPlotVariety(e.target.value)}
                    placeholder="Ex.: TMG 7062 IPRO"
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    pH Médio do Solo
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="4"
                    max="8"
                    value={newPlotPh}
                    onChange={(e) => setNewPlotPh(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Meta Produtividade (sc/ha)
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="10"
                    value={newPlotTarget}
                    onChange={(e) => setNewPlotTarget(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewPlotModal(false)}
                  className="px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-100 rounded-lg cursor-pointer"
                >
                  Voltar ao Desenho
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                >
                  {isSubmitting ? 'Salvando...' : 'Salvar Talhão'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Existing Plot Metadata Modal */}
      {showEditMetaModal && selectedPlot && (
        <div className="fixed inset-0 z-50 bg-neutral-950/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-neutral-200 rounded-xl w-full max-w-md overflow-hidden shadow-lg">
            <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-neutral-900">
                  Editar Cadastro do Talhão
                </h3>
                <p className="text-xs text-neutral-500 font-mono mt-0.5 tabular-nums">
                  {selectedPlot.code} · {formatNumberBR(selectedPlot.areaHa, 1)} ha
                </p>
              </div>
              <button
                onClick={() => setShowEditMetaModal(false)}
                className="p-1.5 text-neutral-400 hover:text-neutral-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveMetadata} className="p-5 space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Código
                  </label>
                  <input
                    type="text"
                    required
                    value={metaCode}
                    onChange={(e) => setMetaCode(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Nome do Talhão
                  </label>
                  <input
                    type="text"
                    required
                    value={metaName}
                    onChange={(e) => setMetaName(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Cultura
                  </label>
                  <select
                    value={metaCrop}
                    onChange={(e) => setMetaCrop(e.target.value as CropType)}
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  >
                    <option value="Soja">Soja</option>
                    <option value="Milho">Milho</option>
                    <option value="Algodão">Algodão</option>
                    <option value="Trigo">Trigo</option>
                    <option value="Café">Café</option>
                    <option value="Pastagem">Pastagem</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Situação
                  </label>
                  <select
                    value={metaStatus}
                    onChange={(e) => setMetaStatus(e.target.value as PlotStatus)}
                    className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                  >
                    <option value="Em Cultivo">Em Cultivo</option>
                    <option value="Preparo">Preparo</option>
                    <option value="Aplicação Pendente">Aplicação Pendente</option>
                    <option value="Colhido">Colhido</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                  Cultivar / Variedade
                </label>
                <input
                  type="text"
                  value={metaVariety}
                  onChange={(e) => setMetaVariety(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    pH Solo
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="4"
                    max="8"
                    value={metaPh}
                    onChange={(e) => setMetaPh(e.target.value)}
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
                    min="0"
                    max="100"
                    value={metaMoisture}
                    onChange={(e) => setMetaMoisture(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Meta (sc/ha)
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="1"
                    value={metaTarget}
                    onChange={(e) => setMetaTarget(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-neutral-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                  Observações Técnicas
                </label>
                <input
                  type="text"
                  value={metaNotes}
                  onChange={(e) => setMetaNotes(e.target.value)}
                  placeholder="Ex.: Área com curva de nível corrigida"
                  className="w-full px-3 py-2 text-sm bg-white border border-neutral-300 rounded-lg"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowEditMetaModal(false)}
                  className="px-4 py-2 text-xs font-medium text-neutral-700 hover:bg-neutral-100 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {isSubmitting ? 'Salvando...' : 'Salvar Dados'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
