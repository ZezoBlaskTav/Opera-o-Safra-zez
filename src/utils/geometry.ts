import type { GeoPoint, Point2D, PlotZone } from '../types/agro';

// 1 SVG unit = 3.5 meters -> 1 unit^2 = 12.25 m^2
const METERS_PER_UNIT = 3.5;
const SQ_METERS_PER_HECTARE = 10000;
const EARTH_RADIUS_M = 6378137;

// Real agricultural farmland region near Sorriso - MT, Brazil
export const DEFAULT_FARM_CENTER: GeoPoint = {
  lat: -12.502,
  lng: -55.768,
};

export function svgPointsToGeo(
  points: Point2D[],
  origin: GeoPoint = DEFAULT_FARM_CENTER
): GeoPoint[] {
  const cosLat = Math.cos((origin.lat * Math.PI) / 180);
  const metersPerDegLat = (Math.PI / 180) * EARTH_RADIUS_M;
  const metersPerDegLng = metersPerDegLat * cosLat;

  return points.map((pt) => {
    const dxMeters = (pt.x - 500) * METERS_PER_UNIT;
    const dyMeters = -(pt.y - 280) * METERS_PER_UNIT;
    return {
      lat: Math.round((origin.lat + dyMeters / metersPerDegLat) * 1e6) / 1e6,
      lng: Math.round((origin.lng + dxMeters / metersPerDegLng) * 1e6) / 1e6,
    };
  });
}

export function geoPointsToSvg(
  geoPoints: GeoPoint[],
  origin: GeoPoint = DEFAULT_FARM_CENTER
): Point2D[] {
  if (geoPoints.length === 0) return [];
  const cosLat = Math.cos((origin.lat * Math.PI) / 180);
  const metersPerDegLat = (Math.PI / 180) * EARTH_RADIUS_M;
  const metersPerDegLng = metersPerDegLat * cosLat;

  return geoPoints.map((pt) => {
    const dxMeters = (pt.lng - origin.lng) * metersPerDegLng;
    const dyMeters = (pt.lat - origin.lat) * metersPerDegLat;
    return {
      x: Math.round((500 + dxMeters / METERS_PER_UNIT) * 10) / 10,
      y: Math.round((280 - dyMeters / METERS_PER_UNIT) * 10) / 10,
    };
  });
}

export function calculatePolygonAreaHa(points: Point2D[]): number {
  if (points.length < 3) return 0;
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    area += points[i].x * points[j].y;
    area -= points[j].x * points[i].y;
  }
  const unitArea = Math.abs(area) / 2;
  const ha = (unitArea * METERS_PER_UNIT * METERS_PER_UNIT) / SQ_METERS_PER_HECTARE;
  return Math.round(ha * 10) / 10;
}

export function calculateGeoPolygonAreaHa(geoPoints: GeoPoint[]): number {
  if (geoPoints.length < 3) return 0;
  const lat0 = geoPoints.reduce((s, p) => s + p.lat, 0) / geoPoints.length;
  const lng0 = geoPoints.reduce((s, p) => s + p.lng, 0) / geoPoints.length;
  const cosLat = Math.cos((lat0 * Math.PI) / 180);
  const metersPerDegLat = (Math.PI / 180) * EARTH_RADIUS_M;
  const metersPerDegLng = metersPerDegLat * cosLat;

  const projected = geoPoints.map((p) => ({
    x: (p.lng - lng0) * metersPerDegLng,
    y: (p.lat - lat0) * metersPerDegLat,
  }));

  let area = 0;
  for (let i = 0; i < projected.length; i++) {
    const j = (i + 1) % projected.length;
    area += projected[i].x * projected[j].y;
    area -= projected[j].x * projected[i].y;
  }
  const sqMeters = Math.abs(area) / 2;
  return Math.round((sqMeters / SQ_METERS_PER_HECTARE) * 10) / 10;
}

export function calculateGeoPolygonPerimeterM(geoPoints: GeoPoint[]): number {
  if (geoPoints.length < 2) return 0;
  const lat0 = geoPoints.reduce((s, p) => s + p.lat, 0) / geoPoints.length;
  const cosLat = Math.cos((lat0 * Math.PI) / 180);
  const metersPerDegLat = (Math.PI / 180) * EARTH_RADIUS_M;
  const metersPerDegLng = metersPerDegLat * cosLat;

  let perimeter = 0;
  for (let i = 0; i < geoPoints.length; i++) {
    const j = (i + 1) % geoPoints.length;
    const dx = (geoPoints[j].lng - geoPoints[i].lng) * metersPerDegLng;
    const dy = (geoPoints[j].lat - geoPoints[i].lat) * metersPerDegLat;
    perimeter += Math.hypot(dx, dy);
  }
  return Math.round(perimeter);
}

export function getPolygonCentroid(points: Point2D[]): Point2D {
  if (points.length === 0) return { x: 0, y: 0 };
  let x = 0;
  let y = 0;
  for (const pt of points) {
    x += pt.x;
    y += pt.y;
  }
  return {
    x: x / points.length,
    y: y / points.length,
  };
}

export function getGeoPolygonCentroid(geoPoints: GeoPoint[]): GeoPoint {
  if (geoPoints.length === 0) return DEFAULT_FARM_CENTER;
  let lat = 0;
  let lng = 0;
  for (const pt of geoPoints) {
    lat += pt.lat;
    lng += pt.lng;
  }
  return {
    lat: lat / geoPoints.length,
    lng: lng / geoPoints.length,
  };
}

export function pointsToSvgString(points: Point2D[]): string {
  return points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

export function getBoundingBox(points: Point2D[]) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return { minX, maxX, minY, maxY, width: maxX - minX, height: maxY - minY };
}

/**
 * Clips a geographic polygon to the longitudinal band [minLng, maxLng]
 * using Sutherland-Hodgman clipping so VRA strips conform exactly to plot borders.
 */
function clipGeoPolygonByLngBand(
  poly: GeoPoint[],
  minLng: number,
  maxLng: number
): GeoPoint[] {
  const clipEdge = (
    pts: GeoPoint[],
    inside: (p: GeoPoint) => boolean,
    intersect: (a: GeoPoint, b: GeoPoint) => GeoPoint
  ): GeoPoint[] => {
    if (pts.length === 0) return [];
    const out: GeoPoint[] = [];
    for (let i = 0; i < pts.length; i++) {
      const curr = pts[i];
      const prev = pts[(i + pts.length - 1) % pts.length];
      const currIn = inside(curr);
      const prevIn = inside(prev);
      if (currIn) {
        if (!prevIn) out.push(intersect(prev, curr));
        out.push(curr);
      } else if (prevIn) {
        out.push(intersect(prev, curr));
      }
    }
    return out;
  };

  const intersectVertical = (a: GeoPoint, b: GeoPoint, targetLng: number): GeoPoint => {
    const denom = b.lng - a.lng;
    const t = Math.abs(denom) < 1e-12 ? 0 : (targetLng - a.lng) / denom;
    return {
      lat: a.lat + t * (b.lat - a.lat),
      lng: targetLng,
    };
  };

  const afterLeft = clipEdge(
    poly,
    (p) => p.lng >= minLng,
    (a, b) => intersectVertical(a, b, minLng)
  );
  return clipEdge(
    afterLeft,
    (p) => p.lng <= maxLng,
    (a, b) => intersectVertical(a, b, maxLng)
  );
}

/**
 * Generates 3 proportional agronomic variable-rate zones inside a plot's geometry
 * (both SVG polygon and real WGS84 geoPolygon clipped to the exact plot boundary).
 */
export function generateVariableRateZones(
  plotId: string,
  polygon: Point2D[],
  totalAreaHa: number,
  geoPolygon?: GeoPoint[]
): PlotZone[] {
  const box = getBoundingBox(polygon);
  const x1 = box.minX;
  const x2 = box.minX + box.width * 0.34;
  const x3 = box.minX + box.width * 0.68;
  const x4 = box.maxX;
  const y1 = box.minY;
  const y2 = box.maxY;

  let geoZ1: GeoPoint[] | undefined;
  let geoZ2: GeoPoint[] | undefined;
  let geoZ3: GeoPoint[] | undefined;
  let a1 = Math.round(totalAreaHa * 0.32 * 10) / 10;
  let a2 = Math.round(totalAreaHa * 0.38 * 10) / 10;
  let a3 = Math.max(0.5, Math.round((totalAreaHa - a1 - a2) * 10) / 10);

  if (geoPolygon && geoPolygon.length >= 3) {
    const lngs = geoPolygon.map((p) => p.lng);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const span = maxLng - minLng;
    const b1 = minLng + span * 0.34;
    const b2 = minLng + span * 0.68;

    geoZ1 = clipGeoPolygonByLngBand(geoPolygon, minLng - 1e-6, b1);
    geoZ2 = clipGeoPolygonByLngBand(geoPolygon, b1, b2);
    geoZ3 = clipGeoPolygonByLngBand(geoPolygon, b2, maxLng + 1e-6);

    const g1 = calculateGeoPolygonAreaHa(geoZ1);
    const g2 = calculateGeoPolygonAreaHa(geoZ2);
    const g3 = calculateGeoPolygonAreaHa(geoZ3);
    if (g1 + g2 + g3 > 0) {
      a1 = g1;
      a2 = g2;
      a3 = Math.max(0.1, Math.round((totalAreaHa - a1 - a2) * 10) / 10);
    }
  }

  return [
    {
      id: `${plotId}-z1`,
      name: 'Zona A · Alta Fertilidade',
      rateMultiplier: 0.85,
      label: 'Dose Reduzida',
      areaHa: a1,
      color: '#16A34A',
      polygon: [
        { x: x1, y: y1 },
        { x: x2, y: y1 },
        { x: x2, y: y2 },
        { x: x1, y: y2 },
      ],
      geoPolygon: geoZ1,
    },
    {
      id: `${plotId}-z2`,
      name: 'Zona B · Padrão',
      rateMultiplier: 1.0,
      label: 'Taxa Padrão',
      areaHa: a2,
      color: '#CA8A04',
      polygon: [
        { x: x2, y: y1 },
        { x: x3, y: y1 },
        { x: x3, y: y2 },
        { x: x2, y: y2 },
      ],
      geoPolygon: geoZ2,
    },
    {
      id: `${plotId}-z3`,
      name: 'Zona C · Correção Intensiva',
      rateMultiplier: 1.25,
      label: 'Reforço',
      areaHa: a3,
      color: '#DC2626',
      polygon: [
        { x: x3, y: y1 },
        { x: x4, y: y1 },
        { x: x4, y: y2 },
        { x: x3, y: y2 },
      ],
      geoPolygon: geoZ3,
    },
  ];
}

export function formatCurrencyBRL(value: number, decimals = 2): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatNumberBR(value: number, decimals = 1): string {
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatDateTimeBR(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}
