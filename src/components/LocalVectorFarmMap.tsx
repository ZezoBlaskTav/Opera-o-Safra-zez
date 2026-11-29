import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Maximize2,
  RefreshCw,
  Tractor,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { CropType, FieldPlot, GeoPoint, Point2D } from '../types/agro';
import {
  calculateGeoPolygonAreaHa,
  calculateGeoPolygonPerimeterM,
  formatNumberBR,
  geoPointsToSvg,
  getPolygonCentroid,
  pointsToSvgString,
  svgPointsToGeo,
} from '../utils/geometry';
import type { MapLayerMode } from './RealFarmMap';

interface LocalVectorFarmMapProps {
  plots: FieldPlot[];
  selectedPlotId: string | null;
  onSelectPlot: (plotId: string) => void;
  layerMode: MapLayerMode;
  applicationsByPlot: Record<string, number>;
  activeMachinesByPlot: Record<string, number>;
  isDrawing: boolean;
  draftPoints: GeoPoint[];
  onChangeDraftPoints: (points: GeoPoint[]) => void;
  onFinishDrawing: () => void;
  editingPlotId: string | null;
  editedPoints: GeoPoint[];
  onChangeEditedPoints: (points: GeoPoint[]) => void;
  statusBadge?: string;
  onRetryGoogleMaps?: () => void;
}

const CROP_PALETTE: Record<CropType, { fill: string; stroke: string }> = {
  Soja: { fill: 'rgba(22, 163, 74, 0.36)', stroke: '#15803D' },
  Milho: { fill: 'rgba(217, 119, 6, 0.34)', stroke: '#B45309' },
  Algodão: { fill: 'rgba(37, 99, 235, 0.30)', stroke: '#1D4ED8' },
  Trigo: { fill: 'rgba(180, 83, 9, 0.32)', stroke: '#92400E' },
  Café: { fill: 'rgba(120, 53, 15, 0.34)', stroke: '#78350F' },
  Pastagem: { fill: 'rgba(101, 163, 13, 0.34)', stroke: '#4D7C0F' },
};

const BASE_W = 1000;
const BASE_H = 560;

function getPlotSvgPoints(plot: FieldPlot): Point2D[] {
  if (plot.geoPolygon && plot.geoPolygon.length >= 3) {
    return geoPointsToSvg(plot.geoPolygon);
  }
  return plot.polygon;
}

export const LocalVectorFarmMap: React.FC<LocalVectorFarmMapProps> = ({
  plots,
  selectedPlotId,
  onSelectPlot,
  layerMode,
  applicationsByPlot,
  activeMachinesByPlot,
  isDrawing,
  draftPoints,
  onChangeDraftPoints,
  onFinishDrawing,
  editingPlotId,
  editedPoints,
  onChangeEditedPoints,
  statusBadge,
  onRetryGoogleMaps,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [hoverSvg, setHoverSvg] = useState<Point2D | null>(null);
  const [dragState, setDragState] = useState<
    | { kind: 'pan'; startClientX: number; startClientY: number; origPan: Point2D; moved: boolean }
    | { kind: 'vertex'; index: number }
    | null
  >(null);

  const viewBox = useMemo(() => {
    const w = BASE_W / zoom;
    const h = BASE_H / zoom;
    const x = (BASE_W - w) / 2 + pan.x;
    const y = (BASE_H - h) / 2 + pan.y;
    return `${x} ${y} ${w} ${h}`;
  }, [zoom, pan]);

  const clientToSvg = useCallback((clientX: number, clientY: number): Point2D => {
    const svg = svgRef.current;
    if (!svg) return { x: 500, y: 280 };
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return { x: 500, y: 280 };
    const vb = svg.viewBox.baseVal;
    const x = vb.x + ((clientX - rect.left) / rect.width) * vb.width;
    const y = vb.y + ((clientY - rect.top) / rect.height) * vb.height;
    return {
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
    };
  }, []);

  const draftSvgPoints = useMemo(() => geoPointsToSvg(draftPoints), [draftPoints]);
  const editedSvgPoints = useMemo(() => geoPointsToSvg(editedPoints), [editedPoints]);

  const fitAll = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const liveDraftAreaHa = useMemo(
    () => calculateGeoPolygonAreaHa(draftPoints),
    [draftPoints]
  );
  const liveEditAreaHa = useMemo(
    () => (editingPlotId ? calculateGeoPolygonAreaHa(editedPoints) : 0),
    [editingPlotId, editedPoints]
  );
  const liveEditPerimeterM = useMemo(
    () => (editingPlotId ? calculateGeoPolygonPerimeterM(editedPoints) : 0),
    [editingPlotId, editedPoints]
  );

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || isDrawing || dragState?.kind === 'vertex') return;
    setDragState({
      kind: 'pan',
      startClientX: e.clientX,
      startClientY: e.clientY,
      origPan: pan,
      moved: false,
    });
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (isDrawing) {
      setHoverSvg(clientToSvg(e.clientX, e.clientY));
      return;
    }
    if (!dragState) return;
    if (dragState.kind === 'vertex') {
      const ptSvg = clientToSvg(e.clientX, e.clientY);
      const geoPt = svgPointsToGeo([ptSvg])[0];
      if (!geoPt) return;
      const next = [...editedPoints];
      next[dragState.index] = geoPt;
      onChangeEditedPoints(next);
      return;
    }
    if (dragState.kind === 'pan') {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const dx = ((e.clientX - dragState.startClientX) / Math.max(1, rect.width)) * (BASE_W / zoom);
      const dy = ((e.clientY - dragState.startClientY) / Math.max(1, rect.height)) * (BASE_H / zoom);
      const moved = Math.abs(e.clientX - dragState.startClientX) > 4 || Math.abs(e.clientY - dragState.startClientY) > 4;
      setDragState({ ...dragState, moved });
      setPan({
        x: Math.max(-420, Math.min(420, dragState.origPan.x - dx)),
        y: Math.max(-240, Math.min(240, dragState.origPan.y - dy)),
      });
    }
  };

  const handleSvgPointerUp = () => {
    if (dragState) {
      setDragState(null);
    }
  };

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!isDrawing) return;
    const pt = clientToSvg(e.clientX, e.clientY);
    const geo = svgPointsToGeo([pt])[0];
    if (geo) {
      onChangeDraftPoints([...draftPoints, geo]);
    }
  };

  const handleSvgDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!isDrawing) return;
    e.preventDefault();
    if (draftPoints.length >= 3) {
      onFinishDrawing();
    }
  };

  const insertMidpointVertex = (idx: number) => {
    if (!editingPlotId || editedPoints.length < 3) return;
    const a = editedPoints[idx];
    const b = editedPoints[(idx + 1) % editedPoints.length];
    const mid: GeoPoint = {
      lat: Math.round(((a.lat + b.lat) / 2) * 1e6) / 1e6,
      lng: Math.round(((a.lng + b.lng) / 2) * 1e6) / 1e6,
    };
    const next = [...editedPoints];
    next.splice(idx + 1, 0, mid);
    onChangeEditedPoints(next);
  };

  const removeEditedVertex = (idx: number) => {
    if (!editingPlotId || editedPoints.length <= 3) return;
    const next = editedPoints.filter((_, i) => i !== idx);
    onChangeEditedPoints(next);
  };

  const previewDraftSvg =
    isDrawing && draftSvgPoints.length > 0 && hoverSvg
      ? [...draftSvgPoints, hoverSvg]
      : draftSvgPoints;

  return (
    <div className="relative w-full h-[520px] lg:h-[580px] bg-neutral-900 overflow-hidden select-none">
      {/* Aerial Background Orthoimage */}
      <img
        src="/src/assets/images/farm_aerial_map_1795778580204.jpg"
        alt="Ortomosaico aéreo da fazenda"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover opacity-55 pointer-events-none"
      />

      {/* Subtle geodetic grid overlay */}
      <div
        className="absolute inset-0 pointer-events-none opacity-20"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.22) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }}
      />

      <svg
        ref={svgRef}
        viewBox={viewBox}
        preserveAspectRatio="xMidYMid meet"
        onPointerDown={handleSvgPointerDown}
        onPointerMove={handleSvgPointerMove}
        onPointerUp={handleSvgPointerUp}
        onPointerLeave={() => {
          setHoverSvg(null);
          setDragState(null);
        }}
        onClick={handleSvgClick}
        onDoubleClick={handleSvgDoubleClick}
        className={`relative z-10 w-full h-full ${
          isDrawing ? 'cursor-crosshair' : dragState?.kind === 'pan' ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        role="img"
        aria-label="Mapa vetorial georreferenciado dos talhões"
      >
        {plots.map((plot) => {
          if (editingPlotId === plot.id) return null;
          const pts = getPlotSvgPoints(plot);
          if (pts.length < 3) return null;
          const isSelected = selectedPlotId === plot.id;
          const theme = CROP_PALETTE[plot.crop] || CROP_PALETTE.Soja;
          const appCount = applicationsByPlot[plot.id] || 0;
          const activeMachines = activeMachinesByPlot[plot.id] || 0;
          const center = getPolygonCentroid(pts);

          let fill = theme.fill;
          let stroke = theme.stroke;
          if (layerMode === 'applications') {
            if (appCount === 0) {
              fill = 'rgba(148, 163, 184, 0.34)';
              stroke = '#475569';
            } else if (appCount === 1) {
              fill = 'rgba(22, 163, 74, 0.44)';
              stroke = '#15803D';
            } else {
              fill = 'rgba(21, 128, 61, 0.62)';
              stroke = '#14532D';
            }
          } else if (layerMode === 'vra' && plot.zones.length > 0) {
            fill = 'rgba(255, 255, 255, 0.08)';
          }

          return (
            <g
              key={plot.id}
              onClick={(ev) => {
                if (isDrawing) return;
                ev.stopPropagation();
                onSelectPlot(plot.id);
              }}
              className={isDrawing ? 'pointer-events-none' : 'cursor-pointer'}
            >
              <polygon
                points={pointsToSvgString(pts)}
                fill={fill}
                stroke={isSelected ? '#FFFFFF' : stroke}
                strokeWidth={isSelected ? 3.5 : 2}
              />

              {layerMode === 'vra' &&
                plot.zones.map((zone) => {
                  const zPts =
                    zone.geoPolygon && zone.geoPolygon.length >= 3
                      ? geoPointsToSvg(zone.geoPolygon)
                      : zone.polygon;
                  if (zPts.length < 3) return null;
                  return (
                    <polygon
                      key={zone.id}
                      points={pointsToSvgString(zPts)}
                      fill={zone.color}
                      fillOpacity={0.46}
                      stroke="#FFFFFF"
                      strokeWidth={1.2}
                      strokeOpacity={0.85}
                    />
                  );
                })}

              {/* Label pill */}
              <g transform={`translate(${center.x}, ${center.y})`}>
                <rect
                  x={-52}
                  y={-18}
                  width={104}
                  height={36}
                  rx={6}
                  fill={isSelected ? '#171717' : 'rgba(255,255,255,0.95)'}
                  stroke={isSelected ? '#FFFFFF' : '#D4D4D8'}
                  strokeWidth={1}
                />
                <text
                  x={0}
                  y={-3}
                  textAnchor="middle"
                  fill={isSelected ? '#FFFFFF' : '#171717'}
                  fontSize="11"
                  fontWeight="600"
                >
                  {plot.code} · {plot.crop}
                  {activeMachines > 0 ? ' 🚜' : ''}
                </text>
                <text
                  x={0}
                  y={11}
                  textAnchor="middle"
                  fill={isSelected ? '#D4D4D8' : '#52525B'}
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {formatNumberBR(plot.areaHa, 1)} ha
                  {layerMode === 'vra' && plot.zones.length > 0 ? ' · VRA' : ''}
                </text>
              </g>
            </g>
          );
        })}

        {/* Active vertex editing polygon */}
        {editingPlotId && editedSvgPoints.length >= 3 && (
          <g>
            <polygon
              points={pointsToSvgString(editedSvgPoints)}
              fill="rgba(22, 163, 74, 0.34)"
              stroke="#FFFFFF"
              strokeWidth={3}
            />
            {editedSvgPoints.map((pt, idx) => {
              const nextPt = editedSvgPoints[(idx + 1) % editedSvgPoints.length];
              const midX = (pt.x + nextPt.x) / 2;
              const midY = (pt.y + nextPt.y) / 2;
              return (
                <React.Fragment key={`edit-v-${idx}`}>
                  <circle
                    cx={midX}
                    cy={midY}
                    r={4.5}
                    fill="rgba(255,255,255,0.75)"
                    stroke="#065F46"
                    strokeWidth={1.2}
                    className="cursor-pointer"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      insertMidpointVertex(idx);
                    }}
                  />
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={6.5}
                    fill="#FFFFFF"
                    stroke="#15803D"
                    strokeWidth={2.5}
                    className="cursor-move"
                    onPointerDown={(ev) => {
                      ev.stopPropagation();
                      setDragState({ kind: 'vertex', index: idx });
                    }}
                    onContextMenu={(ev) => {
                      ev.preventDefault();
                      ev.stopPropagation();
                      removeEditedVertex(idx);
                    }}
                  />
                </React.Fragment>
              );
            })}
          </g>
        )}

        {/* Active drawing polygon */}
        {isDrawing && previewDraftSvg.length > 0 && (
          <g>
            {previewDraftSvg.length >= 2 && (
              <polygon
                points={pointsToSvgString(previewDraftSvg)}
                fill="rgba(22, 163, 74, 0.28)"
                stroke="#FFFFFF"
                strokeWidth={2.5}
                strokeDasharray="6 4"
              />
            )}
            {draftSvgPoints.map((pt, idx) => (
              <circle
                key={`draft-v-${idx}`}
                cx={pt.x}
                cy={pt.y}
                r={idx === 0 ? 7 : 5}
                fill={idx === 0 ? '#16A34A' : '#171717'}
                stroke="#FFFFFF"
                strokeWidth={2}
                className={idx === 0 && draftSvgPoints.length >= 3 ? 'cursor-pointer' : ''}
                onClick={(ev) => {
                  if (idx === 0 && draftSvgPoints.length >= 3) {
                    ev.stopPropagation();
                    onFinishDrawing();
                  }
                }}
              />
            ))}
          </g>
        )}
      </svg>

      {/* Top-Left Status / Quick Actions */}
      <div className="absolute top-3 left-3 right-14 z-20 flex flex-wrap items-center gap-2 pointer-events-none">
        {statusBadge && (
          <div className="pointer-events-auto inline-flex items-center gap-2 px-3 py-1.5 text-[11px] font-medium bg-white/95 backdrop-blur-xs border border-neutral-300 text-neutral-800 rounded-lg shadow-sm">
            <span className="w-2 h-2 rounded-full bg-emerald-600 shrink-0" />
            <span>{statusBadge}</span>
            {onRetryGoogleMaps && (
              <button
                type="button"
                onClick={onRetryGoogleMaps}
                className="inline-flex items-center gap-1 text-emerald-700 hover:text-emerald-900 font-semibold underline underline-offset-2 cursor-pointer ml-1"
              >
                <RefreshCw className="w-3 h-3" />
                Satélite Google
              </button>
            )}
          </div>
        )}
        <button
          type="button"
          onClick={fitAll}
          title="Enquadrar todos os talhões"
          className="pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-white/95 backdrop-blur-xs border border-neutral-300 text-neutral-800 hover:bg-white rounded-lg shadow-sm cursor-pointer"
        >
          <Crosshair className="w-3.5 h-3.5 text-neutral-700" />
          <span className="hidden sm:inline">Enquadrar Talhões</span>
        </button>
      </div>

      {/* Top Right Zoom Controls */}
      <div className="absolute top-3 right-3 z-20 flex flex-col bg-white/95 backdrop-blur-xs border border-neutral-300 rounded-lg shadow-sm overflow-hidden">
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(4, Math.round((z + 0.35) * 100) / 100))}
          title="Aumentar zoom"
          className="p-2 text-neutral-700 hover:bg-neutral-100 border-b border-neutral-200 cursor-pointer"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.7, Math.round((z - 0.35) * 100) / 100))}
          title="Diminuir zoom"
          className="p-2 text-neutral-700 hover:bg-neutral-100 border-b border-neutral-200 cursor-pointer"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={fitAll}
          title="Ajustar zoom aos talhões"
          className="p-2 text-neutral-700 hover:bg-neutral-100 cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Bottom Left Measurements */}
      <div className="absolute bottom-3 left-3 z-20 bg-white/95 backdrop-blur-xs border border-neutral-300 rounded-lg px-3 py-1.5 flex flex-wrap items-center gap-3 text-[11px] text-neutral-800 font-mono tabular-nums shadow-sm pointer-events-none">
        <span>Escala {Math.round(zoom * 100)}%</span>
        {Object.values(activeMachinesByPlot).some((c) => c > 0) && (
          <>
            <span className="text-neutral-300">|</span>
            <span className="inline-flex items-center gap-1 text-emerald-800">
              <Tractor className="w-3 h-3" />
              Frota em campo
            </span>
          </>
        )}
        {isDrawing && (
          <>
            <span className="text-neutral-300">|</span>
            <span className="text-emerald-800 font-semibold">
              Desenhando: {draftPoints.length} vértices · {formatNumberBR(liveDraftAreaHa, 1)} ha
            </span>
          </>
        )}
        {editingPlotId && (
          <>
            <span className="text-neutral-300">|</span>
            <span className="text-emerald-800 font-semibold">
              Editando: {formatNumberBR(liveEditAreaHa, 1)} ha · Perímetro {liveEditPerimeterM} m
            </span>
          </>
        )}
      </div>

      {/* VRA Legend when VRA layer active */}
      {layerMode === 'vra' && (
        <div className="absolute bottom-3 right-3 z-20 bg-white/95 backdrop-blur-xs border border-neutral-300 rounded-lg px-3 py-1.5 text-[11px] text-neutral-800 flex items-center gap-3 shadow-sm pointer-events-none">
          <span className="font-medium text-neutral-900">Taxa Variável:</span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
            0,85x
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" />
            1,00x
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-xs bg-red-600 inline-block" />
            1,25x
          </span>
        </div>
      )}
    </div>
  );
};
