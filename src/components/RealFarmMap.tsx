import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  useApiIsLoaded,
  useApiLoadingStatus,
  APILoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Crosshair,
  LocateFixed,
  Maximize2,
  Search,
  Tractor,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { CropType, FieldPlot, GeoPoint } from '../types/agro';
import {
  DEFAULT_FARM_CENTER,
  calculateGeoPolygonAreaHa,
  calculateGeoPolygonPerimeterM,
  formatNumberBR,
  getGeoPolygonCentroid,
  svgPointsToGeo,
} from '../utils/geometry';
import { LocalVectorFarmMap } from './LocalVectorFarmMap';

export type RealMapTypeId = 'hybrid' | 'satellite' | 'terrain' | 'roadmap';
export type MapLayerMode = 'crop' | 'vra' | 'applications';

interface RealFarmMapProps {
  apiKey: string;
  mapsConfigReady?: boolean;
  plots: FieldPlot[];
  selectedPlotId: string | null;
  onSelectPlot: (plotId: string) => void;
  layerMode: MapLayerMode;
  mapType: RealMapTypeId;
  applicationsByPlot: Record<string, number>;
  activeMachinesByPlot: Record<string, number>;
  // Drawing new plot
  isDrawing: boolean;
  draftPoints: GeoPoint[];
  onChangeDraftPoints: (points: GeoPoint[]) => void;
  onFinishDrawing: () => void;
  // Editing existing plot vertices
  editingPlotId: string | null;
  editedPoints: GeoPoint[];
  onChangeEditedPoints: (points: GeoPoint[]) => void;
  focusTrigger: number;
  onNotify: (msg: string, isError?: boolean) => void;
}

const CROP_PALETTE: Record<CropType, { fill: string; stroke: string }> = {
  Soja: { fill: '#16A34A', stroke: '#15803D' },
  Milho: { fill: '#D97706', stroke: '#B45309' },
  Algodão: { fill: '#2563EB', stroke: '#1D4ED8' },
  Trigo: { fill: '#B45309', stroke: '#92400E' },
  Café: { fill: '#78350F', stroke: '#451A03' },
  Pastagem: { fill: '#65A30D', stroke: '#4D7C0F' },
};

function getPlotGeo(plot: FieldPlot): GeoPoint[] {
  if (plot.geoPolygon && plot.geoPolygon.length >= 3) {
    return plot.geoPolygon;
  }
  return svgPointsToGeo(plot.polygon);
}

// --- Modern Places API (New) Autocomplete Search Bar ---
const PlaceSearchOverlay: React.FC<{
  onNotify: (msg: string, isError?: boolean) => void;
}> = ({ onNotify }) => {
  const map = useMap();
  const placesLib = useMapsLibrary('places');

  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<
    google.maps.places.AutocompleteSuggestion[]
  >([]);
  const [isSearching, setIsSearching] = useState(false);
  const [open, setOpen] = useState(false);

  const sessionTokenRef =
    useRef<google.maps.places.AutocompleteSessionToken | null>(null);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    setSuggestions([]);
    setOpen(false);
  }, []);

  useEffect(() => {
    if (!placesLib || !query.trim() || query.trim().length < 2) {
      setSuggestions([]);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new AutocompleteSessionToken();
        }
        setIsSearching(true);
        const res = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: query.trim(),
          sessionToken: sessionTokenRef.current,
          includedRegionCodes: ['br'],
        });
        setSuggestions(res.suggestions || []);
        setOpen(true);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setSuggestions([]);
      } finally {
        setIsSearching(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [placesLib, query]);

  const handleSelectSuggestion = async (
    suggestion: google.maps.places.AutocompleteSuggestion
  ) => {
    if (!placesLib || !map || !suggestion.placePrediction) return;
    try {
      const place = suggestion.placePrediction.toPlace();
      await place.fetchFields({
        fields: ['viewport', 'location', 'displayName', 'formattedAddress'],
      });
      if (place.viewport) {
        map.fitBounds(place.viewport);
      } else if (place.location) {
        map.panTo(place.location);
        map.setZoom(15);
      }
      setQuery(place.formattedAddress || place.displayName || '');
      resetSession();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      } else {
        onNotify('Não foi possível localizar o endereço selecionado.', true);
      }
    }
  };

  return (
    <div className="relative w-full max-w-xs sm:max-w-sm">
      <div className="relative flex items-center">
        <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!e.target.value.trim()) setOpen(false);
          }}
          onFocus={() => {
            if (suggestions.length > 0) setOpen(true);
          }}
          placeholder="Buscar cidade, rodovia ou fazenda..."
          className="w-full pl-8 pr-7 py-1.5 text-xs bg-white/95 backdrop-blur-xs border border-neutral-300 rounded-lg shadow-sm text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              resetSession();
            }}
            className="absolute right-2 text-neutral-400 hover:text-neutral-700 cursor-pointer"
            aria-label="Limpar busca"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {open && (suggestions.length > 0 || isSearching) && (
        <ul className="absolute left-0 right-0 mt-1 bg-white border border-neutral-200 rounded-lg shadow-lg overflow-hidden z-30 max-h-56 overflow-y-auto divide-y divide-neutral-100">
          {isSearching && suggestions.length === 0 ? (
            <li className="px-3 py-2 text-xs text-neutral-500">Buscando locais...</li>
          ) : (
            suggestions.map((sug, idx) => (
              <li
                key={idx}
                onClick={() => void handleSelectSuggestion(sug)}
                className="px-3 py-2 text-xs text-neutral-800 hover:bg-emerald-50 cursor-pointer transition-colors"
              >
                {sug.placePrediction?.text.text}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
};

// --- Internal Canvas managing GoogleMap overlays, drawing & vertex editing ---
const RealFarmMapCanvas: React.FC<Omit<RealFarmMapProps, 'apiKey' | 'mapsConfigReady'>> = ({
  plots,
  selectedPlotId,
  onSelectPlot,
  layerMode,
  mapType,
  applicationsByPlot,
  activeMachinesByPlot,
  isDrawing,
  draftPoints,
  onChangeDraftPoints,
  onFinishDrawing,
  editingPlotId,
  editedPoints,
  onChangeEditedPoints,
  focusTrigger,
  onNotify,
}) => {
  const map = useMap();
  const geometryLib = useMapsLibrary('geometry');
  const isLoaded = useApiIsLoaded();

  const [hoverGeo, setHoverGeo] = useState<GeoPoint | null>(null);
  const [liveMapZoom, setLiveMapZoom] = useState<number>(15);

  const draftPointsRef = useRef<GeoPoint[]>(draftPoints);
  draftPointsRef.current = draftPoints;

  const isDrawingRef = useRef(isDrawing);
  isDrawingRef.current = isDrawing;

  const onSelectPlotRef = useRef(onSelectPlot);
  onSelectPlotRef.current = onSelectPlot;

  // Store imperative Polygon instances in plain dictionary (never `new Map()`!)
  const plotPolygonsRef = useRef<Record<string, google.maps.Polygon>>({});
  const zonePolygonsRef = useRef<google.maps.Polygon[]>([]);
  const draftOverlayRef = useRef<google.maps.Polygon | null>(null);
  const editPolygonRef = useRef<google.maps.Polygon | null>(null);

  const plotGeometryCache = useMemo(
    () =>
      plots.map((plot) => {
        const geo = getPlotGeo(plot);
        return {
          plot,
          geo,
          center: getGeoPolygonCentroid(geo),
        };
      }),
    [plots]
  );

  const defaultBounds = useMemo(() => {
    const allPts = plotGeometryCache.flatMap((entry) => entry.geo);
    if (allPts.length === 0) return undefined;
    let north = -90;
    let south = 90;
    let east = -180;
    let west = 180;
    for (const pt of allPts) {
      if (pt.lat > north) north = pt.lat;
      if (pt.lat < south) south = pt.lat;
      if (pt.lng > east) east = pt.lng;
      if (pt.lng < west) west = pt.lng;
    }
    return { north, south, east, west, padding: 48 };
  }, [plotGeometryCache]);

  const fitAllPlots = useCallback(() => {
    if (!map || plots.length === 0 || !window.google?.maps) return;
    const bounds = new google.maps.LatLngBounds();
    for (const entry of plotGeometryCache) {
      for (const pt of entry.geo) {
        bounds.extend(pt);
      }
    }
    if (!bounds.isEmpty()) {
      map.fitBounds(bounds, 48);
    }
  }, [map, plots.length, plotGeometryCache]);

  const fitSelectedPlot = useCallback(
    (targetId: string | null) => {
      if (!map || !targetId || !window.google?.maps) return;
      const entry = plotGeometryCache.find((p) => p.plot.id === targetId);
      if (!entry) return;
      const bounds = new google.maps.LatLngBounds();
      for (const pt of entry.geo) {
        bounds.extend(pt);
      }
      if (!bounds.isEmpty()) {
        map.fitBounds(bounds, 80);
      }
    },
    [map, plotGeometryCache]
  );

  // Refocus when user clicks a plot chip or triggers focus
  useEffect(() => {
    if (focusTrigger > 0 && selectedPlotId) {
      fitSelectedPlot(selectedPlotId);
    }
  }, [focusTrigger, selectedPlotId, fitSelectedPlot]);

  // Update mapTypeId imperatively when toggled
  useEffect(() => {
    if (map) {
      map.setMapTypeId(mapType);
    }
  }, [map, mapType]);

  // Sync plot polygons (non-edited plots)
  useEffect(() => {
    if (!map || !window.google?.maps) return;

    Object.values(plotPolygonsRef.current).forEach((poly) => {
      google.maps.event.clearInstanceListeners(poly);
      poly.setMap(null);
    });
    plotPolygonsRef.current = {};

    zonePolygonsRef.current.forEach((zp) => zp.setMap(null));
    zonePolygonsRef.current = [];

    for (const { plot, geo } of plotGeometryCache) {
      if (editingPlotId === plot.id) continue;

      const isSelected = selectedPlotId === plot.id;
      const cropTheme = CROP_PALETTE[plot.crop] || CROP_PALETTE.Soja;
      const appCount = applicationsByPlot[plot.id] || 0;

      let fillColor = cropTheme.fill;
      let strokeColor = cropTheme.stroke;
      let fillOpacity = isSelected ? 0.42 : 0.3;

      if (layerMode === 'applications') {
        if (appCount === 0) {
          fillColor = '#94A3B8';
          strokeColor = '#475569';
          fillOpacity = 0.28;
        } else if (appCount === 1) {
          fillColor = '#16A34A';
          strokeColor = '#15803D';
          fillOpacity = 0.38;
        } else {
          fillColor = '#15803D';
          strokeColor = '#14532D';
          fillOpacity = 0.56;
        }
      } else if (layerMode === 'vra' && plot.zones.length > 0) {
        fillOpacity = 0.08;
      }

      const polygon = new google.maps.Polygon({
        map,
        paths: geo,
        fillColor,
        fillOpacity,
        strokeColor: isSelected ? '#FFFFFF' : strokeColor,
        strokeWeight: isSelected ? 3.5 : 2,
        strokeOpacity: 0.95,
        clickable: !isDrawing,
        zIndex: isSelected ? 5 : 2,
      });

      polygon.addListener('click', () => {
        if (!isDrawingRef.current) {
          onSelectPlotRef.current(plot.id);
        }
      });

      plotPolygonsRef.current[plot.id] = polygon;

      if (layerMode === 'vra' && plot.zones.length > 0) {
        for (const zone of plot.zones) {
          const zPath =
            zone.geoPolygon && zone.geoPolygon.length >= 3
              ? zone.geoPolygon
              : svgPointsToGeo(zone.polygon);
          if (zPath.length < 3) continue;
          const zPoly = new google.maps.Polygon({
            map,
            paths: zPath,
            fillColor: zone.color,
            fillOpacity: 0.46,
            strokeColor: '#FFFFFF',
            strokeWeight: 1.2,
            strokeOpacity: 0.85,
            clickable: !isDrawing,
            zIndex: isSelected ? 6 : 3,
          });
          zPoly.addListener('click', () => {
            if (!isDrawingRef.current) {
              onSelectPlotRef.current(plot.id);
            }
          });
          zonePolygonsRef.current.push(zPoly);
        }
      }
    }

    return () => {
      Object.values(plotPolygonsRef.current).forEach((poly) => {
        google.maps.event.clearInstanceListeners(poly);
        poly.setMap(null);
      });
      plotPolygonsRef.current = {};
      zonePolygonsRef.current.forEach((zp) => zp.setMap(null));
      zonePolygonsRef.current = [];
    };
  }, [
    map,
    plotGeometryCache,
    selectedPlotId,
    editingPlotId,
    layerMode,
    applicationsByPlot,
    isDrawing,
  ]);

  // --- Editable Polygon Mode for Existing Plot Vertices ---
  useEffect(() => {
    if (!map || !window.google?.maps || !editingPlotId) {
      if (editPolygonRef.current) {
        google.maps.event.clearInstanceListeners(editPolygonRef.current);
        editPolygonRef.current.setMap(null);
        editPolygonRef.current = null;
      }
      return;
    }

    const poly = new google.maps.Polygon({
      map,
      paths: editedPoints,
      fillColor: '#16A34A',
      fillOpacity: 0.32,
      strokeColor: '#FFFFFF',
      strokeWeight: 3,
      editable: true,
      draggable: true,
      zIndex: 20,
    });
    editPolygonRef.current = poly;

    const path = poly.getPath();
    const syncPath = () => {
      const next: GeoPoint[] = [];
      for (let i = 0; i < path.getLength(); i++) {
        const pt = path.getAt(i);
        next.push({
          lat: Math.round(pt.lat() * 1e6) / 1e6,
          lng: Math.round(pt.lng() * 1e6) / 1e6,
        });
      }
      onChangeEditedPoints(next);
    };

    const l1 = path.addListener('set_at', syncPath);
    const l2 = path.addListener('insert_at', syncPath);
    const l3 = path.addListener('remove_at', syncPath);

    const l4 = poly.addListener('rightclick', (e: google.maps.PolyMouseEvent) => {
      if (e.vertex !== undefined && path.getLength() > 3) {
        path.removeAt(e.vertex);
      }
    });

    return () => {
      google.maps.event.removeListener(l1);
      google.maps.event.removeListener(l2);
      google.maps.event.removeListener(l3);
      google.maps.event.removeListener(l4);
      poly.setMap(null);
      editPolygonRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, editingPlotId]);

  // --- Drawing Mode ---
  useEffect(() => {
    if (!map || !window.google?.maps) return;

    if (!isDrawing) {
      map.setOptions({ draggableCursor: null });
      setHoverGeo(null);
      if (draftOverlayRef.current) {
        draftOverlayRef.current.setMap(null);
        draftOverlayRef.current = null;
      }
      return;
    }

    map.setOptions({ draggableCursor: 'crosshair' });

    const clickListener = map.addListener(
      'click',
      (e: google.maps.MapMouseEvent) => {
        if (!e.latLng) return;
        const nextPt: GeoPoint = {
          lat: Math.round(e.latLng.lat() * 1e6) / 1e6,
          lng: Math.round(e.latLng.lng() * 1e6) / 1e6,
        };
        onChangeDraftPoints([...draftPointsRef.current, nextPt]);
      }
    );

    const moveListener = map.addListener(
      'mousemove',
      (e: google.maps.MapMouseEvent) => {
        if (!e.latLng) return;
        setHoverGeo({
          lat: e.latLng.lat(),
          lng: e.latLng.lng(),
        });
      }
    );

    const dblClickListener = map.addListener(
      'dblclick',
      (e: google.maps.MapMouseEvent) => {
        e.domEvent?.preventDefault?.();
        e.domEvent?.stopPropagation?.();
        if (draftPointsRef.current.length >= 3) {
          onFinishDrawing();
        }
      }
    );

    return () => {
      google.maps.event.removeListener(clickListener);
      google.maps.event.removeListener(moveListener);
      google.maps.event.removeListener(dblClickListener);
      map.setOptions({ draggableCursor: null });
    };
  }, [map, isDrawing, onChangeDraftPoints, onFinishDrawing]);

  useEffect(() => {
    if (!map || !window.google?.maps) return;

    if (!isDrawing || draftPoints.length === 0) {
      if (draftOverlayRef.current) {
        draftOverlayRef.current.setMap(null);
        draftOverlayRef.current = null;
      }
      return;
    }

    const previewPath = hoverGeo ? [...draftPoints, hoverGeo] : draftPoints;
    if (!draftOverlayRef.current) {
      draftOverlayRef.current = new google.maps.Polygon({
        map,
        paths: previewPath,
        fillColor: '#16A34A',
        fillOpacity: 0.28,
        strokeColor: '#FFFFFF',
        strokeWeight: 2.5,
        clickable: false,
        zIndex: 25,
      });
    } else {
      draftOverlayRef.current.setPath(previewPath);
    }
  }, [map, isDrawing, draftPoints, hoverGeo]);

  const computeGeodesicHa = useCallback(
    (pts: GeoPoint[]) => {
      if (pts.length < 3) return 0;
      if (geometryLib?.spherical?.computeArea && window.google?.maps) {
        const latLngs = pts.map((p) => new google.maps.LatLng(p.lat, p.lng));
        const sqm = geometryLib.spherical.computeArea(latLngs);
        return Math.round((sqm / 10000) * 10) / 10;
      }
      return calculateGeoPolygonAreaHa(pts);
    },
    [geometryLib]
  );

  const liveDraftAreaHa = useMemo(
    () => computeGeodesicHa(draftPoints),
    [computeGeodesicHa, draftPoints]
  );

  const liveEditAreaHa = useMemo(
    () => (editingPlotId ? computeGeodesicHa(editedPoints) : 0),
    [computeGeodesicHa, editingPlotId, editedPoints]
  );

  const liveEditPerimeterM = useMemo(
    () => (editingPlotId ? calculateGeoPolygonPerimeterM(editedPoints) : 0),
    [editingPlotId, editedPoints]
  );

  const handleLocateMe = () => {
    if (!navigator.geolocation || !map) {
      onNotify('Geolocalização indisponível neste navegador.', true);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const target = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        map.panTo(target);
        map.setZoom(16);
        onNotify('Mapa centralizado na sua localização atual.');
      },
      () => {
        onNotify('Permissão de localização negada ou indisponível.', true);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  return (
    <div className="relative w-full h-[520px] lg:h-[580px] bg-neutral-200 overflow-hidden">
      <GoogleMap
        defaultBounds={defaultBounds}
        defaultCenter={defaultBounds ? undefined : DEFAULT_FARM_CENTER}
        defaultZoom={defaultBounds ? undefined : 15}
        reuseMaps={true}
        mapId="DEMO_MAP_ID"
        mapTypeId={mapType}
        gestureHandling="greedy"
        disableDefaultUI={true}
        disableDoubleClickZoom={true}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        onZoomChanged={(ev) => {
          const z = ev.map.getZoom();
          if (typeof z === 'number') setLiveMapZoom(z);
        }}
        className="w-full h-full"
      >
        {isLoaded &&
          plotGeometryCache.map(({ plot, center }) => {
            if (editingPlotId === plot.id) return null;
            const isSelected = selectedPlotId === plot.id;
            const activeMachines = activeMachinesByPlot[plot.id] || 0;

            return (
              <AdvancedMarker
                key={plot.id}
                position={center}
                onClick={() => {
                  if (!isDrawing) onSelectPlot(plot.id);
                }}
              >
                <div
                  className={`px-2.5 py-1 rounded-md border shadow-sm text-center cursor-pointer transition-transform ${
                    isSelected
                      ? 'bg-neutral-900 text-white border-white scale-105'
                      : 'bg-white/95 text-neutral-900 border-neutral-300 hover:bg-white'
                  }`}
                >
                  <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold leading-tight whitespace-nowrap">
                    <span>
                      {plot.code} · {plot.crop}
                    </span>
                    {activeMachines > 0 && (
                      <span
                        title={`${activeMachines} máquina(s) em operação`}
                        className="inline-flex items-center justify-center w-4 h-4 rounded-xs bg-emerald-600 text-white"
                      >
                        <Tractor className="w-2.5 h-2.5" />
                      </span>
                    )}
                  </div>
                  <div
                    className={`text-[10px] font-mono tabular-nums leading-tight ${
                      isSelected ? 'text-neutral-300' : 'text-neutral-600'
                    }`}
                  >
                    {formatNumberBR(plot.areaHa, 1)} ha
                    {layerMode === 'vra' && plot.zones.length > 0 ? ' · VRA' : ''}
                  </div>
                </div>
              </AdvancedMarker>
            );
          })}

        {isLoaded &&
          isDrawing &&
          draftPoints.map((pt, idx) => (
            <AdvancedMarker
              key={`draft-v-${idx}`}
              position={pt}
              onClick={() => {
                if (idx === 0 && draftPoints.length >= 3) {
                  onFinishDrawing();
                }
              }}
            >
              <div
                title={
                  idx === 0 && draftPoints.length >= 3
                    ? 'Clique para fechar o talhão'
                    : `Vértice ${idx + 1}`
                }
                className={`rounded-full border-2 border-white shadow-md ${
                  idx === 0
                    ? 'w-4 h-4 bg-emerald-600 cursor-pointer'
                    : 'w-3 h-3 bg-neutral-900'
                }`}
              />
            </AdvancedMarker>
          ))}
      </GoogleMap>

      {/* Top Left Overlay: Places Search + Geolocation */}
      <div className="absolute top-3 left-3 right-14 z-20 flex flex-wrap items-center gap-2 pointer-events-none">
        <div className="pointer-events-auto flex-1 min-w-[200px] max-w-xs sm:max-w-sm">
          <PlaceSearchOverlay onNotify={onNotify} />
        </div>
        <button
          type="button"
          onClick={handleLocateMe}
          title="Ir para minha localização atual (GPS)"
          className="pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-white/95 backdrop-blur-xs border border-neutral-300 text-neutral-800 hover:bg-white rounded-lg shadow-sm cursor-pointer"
        >
          <LocateFixed className="w-3.5 h-3.5 text-emerald-700" />
          <span className="hidden sm:inline">Minha Localização</span>
        </button>
        <button
          type="button"
          onClick={fitAllPlots}
          title="Enquadrar todos os talhões"
          className="pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-white/95 backdrop-blur-xs border border-neutral-300 text-neutral-800 hover:bg-white rounded-lg shadow-sm cursor-pointer"
        >
          <Crosshair className="w-3.5 h-3.5 text-neutral-700" />
          <span className="hidden md:inline">Enquadrar Talhões</span>
        </button>
      </div>

      {/* Top Right Floating Zoom Controls */}
      <div className="absolute top-3 right-3 z-20 flex flex-col bg-white/95 backdrop-blur-xs border border-neutral-300 rounded-lg shadow-sm overflow-hidden">
        <button
          type="button"
          onClick={() => map && map.setZoom((map.getZoom() || 15) + 1)}
          title="Aumentar zoom"
          className="p-2 text-neutral-700 hover:bg-neutral-100 border-b border-neutral-200 cursor-pointer"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => map && map.setZoom(Math.max(3, (map.getZoom() || 15) - 1))}
          title="Diminuir zoom"
          className="p-2 text-neutral-700 hover:bg-neutral-100 border-b border-neutral-200 cursor-pointer"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={fitAllPlots}
          title="Ajustar zoom aos talhões"
          className="p-2 text-neutral-700 hover:bg-neutral-100 cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Live Coordinates / Measurement Overlay (Bottom Left) */}
      <div className="absolute bottom-3 left-3 z-20 bg-white/95 backdrop-blur-xs border border-neutral-300 rounded-lg px-3 py-1.5 flex flex-wrap items-center gap-3 text-[11px] text-neutral-800 font-mono tabular-nums shadow-sm pointer-events-none">
        <span>Zoom {liveMapZoom}</span>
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

const GoogleMapsBridge: React.FC<Omit<RealFarmMapProps, 'apiKey' | 'mapsConfigReady'>> = (
  props
) => {
  const status = useApiLoadingStatus();
  const [loadTimedOut, setLoadTimedOut] = useState(false);
  const [preferVectorMode, setPreferVectorMode] = useState(false);

  useEffect(() => {
    if (
      status === APILoadingStatus.LOADED ||
      status === APILoadingStatus.FAILED ||
      status === APILoadingStatus.AUTH_FAILURE
    ) {
      return;
    }
    const timer = setTimeout(() => {
      setLoadTimedOut(true);
    }, 5000);
    return () => clearTimeout(timer);
  }, [status]);

  const hasError =
    status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE;

  if (
    status === APILoadingStatus.LOADED &&
    !preferVectorMode &&
    !loadTimedOut
  ) {
    return <RealFarmMapCanvas {...props} />;
  }

  const statusBadge = hasError
    ? 'Modo Vetorial Rápido (Google Maps indisponível)'
    : loadTimedOut
    ? 'Modo Vetorial Rápido (satélite demorou para responder)'
    : preferVectorMode
    ? 'Modo Vetorial Rápido'
    : 'Mapa aberto instantaneamente · Carregando satélite Google...';

  return (
    <LocalVectorFarmMap
      plots={props.plots}
      selectedPlotId={props.selectedPlotId}
      onSelectPlot={props.onSelectPlot}
      layerMode={props.layerMode}
      applicationsByPlot={props.applicationsByPlot}
      activeMachinesByPlot={props.activeMachinesByPlot}
      isDrawing={props.isDrawing}
      draftPoints={props.draftPoints}
      onChangeDraftPoints={props.onChangeDraftPoints}
      onFinishDrawing={props.onFinishDrawing}
      editingPlotId={props.editingPlotId}
      editedPoints={props.editedPoints}
      onChangeEditedPoints={props.onChangeEditedPoints}
      statusBadge={statusBadge}
      onRetryGoogleMaps={
        hasError || loadTimedOut || preferVectorMode
          ? () => {
              setPreferVectorMode(false);
              setLoadTimedOut(false);
            }
          : undefined
      }
    />
  );
};

export const RealFarmMap: React.FC<RealFarmMapProps> = ({
  apiKey,
  mapsConfigReady = true,
  ...rest
}) => {
  if (!mapsConfigReady && !apiKey) {
    return (
      <LocalVectorFarmMap
        plots={rest.plots}
        selectedPlotId={rest.selectedPlotId}
        onSelectPlot={rest.onSelectPlot}
        layerMode={rest.layerMode}
        applicationsByPlot={rest.applicationsByPlot}
        activeMachinesByPlot={rest.activeMachinesByPlot}
        isDrawing={rest.isDrawing}
        draftPoints={rest.draftPoints}
        onChangeDraftPoints={rest.onChangeDraftPoints}
        onFinishDrawing={rest.onFinishDrawing}
        editingPlotId={rest.editingPlotId}
        editedPoints={rest.editedPoints}
        onChangeEditedPoints={rest.onChangeEditedPoints}
        statusBadge="Carregando mapa georreferenciado..."
      />
    );
  }

  if (!apiKey) {
    return (
      <LocalVectorFarmMap
        plots={rest.plots}
        selectedPlotId={rest.selectedPlotId}
        onSelectPlot={rest.onSelectPlot}
        layerMode={rest.layerMode}
        applicationsByPlot={rest.applicationsByPlot}
        activeMachinesByPlot={rest.activeMachinesByPlot}
        isDrawing={rest.isDrawing}
        draftPoints={rest.draftPoints}
        onChangeDraftPoints={rest.onChangeDraftPoints}
        onFinishDrawing={rest.onFinishDrawing}
        editingPlotId={rest.editingPlotId}
        editedPoints={rest.editedPoints}
        onChangeEditedPoints={rest.onChangeEditedPoints}
        statusBadge="Mapa Vetorial Interativo"
      />
    );
  }

  return <GoogleMapsBridge {...rest} />;
};

