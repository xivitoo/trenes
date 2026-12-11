import type { CercaniasNucleo, ServiceType } from '../types/rail';

export const SERVICE_COLORS: Record<ServiceType, string> = {
  cercanias: '#C74E4E',
  media_distancia: '#62C74E',
  alta_velocidad: '#4E8DC7',
  metro: '#8F5EC7',
  metro_ligero: '#C78E4E',
};

export const SERVICE_BG_CLASS: Record<ServiceType, string> = {
  cercanias: 'bg-[#C74E4E]',
  media_distancia: 'bg-[#62C74E]',
  alta_velocidad: 'bg-[#4E8DC7]',
  metro: 'bg-[#8F5EC7]',
  metro_ligero: 'bg-[#C78E4E]',
};

export const SERVICE_LABELS: Record<ServiceType, string> = {
  cercanias: 'Cercanías',
  media_distancia: 'Media Distancia',
  alta_velocidad: 'AVE / LD',
  metro: 'Metro Madrid',
  metro_ligero: 'Metro Ligero',
};

export const NUCLEOS_CERCANIAS: CercaniasNucleo[] = [
  'Todos',
  'Madrid',
  'Barcelona',
  'Valencia',
  'Sevilla',
  'Málaga',
  'Cádiz',
  'Asturias',
  'Bilbao',
  'San Sebastián',
  'Santander',
  'Murcia/Alicante',
  'Zaragoza',
];

const EARTH_RADIUS_M = 6371000;

export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters)) return '—';
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  const km = meters / 1000;
  return km >= 100 ? `${Math.round(km)} km` : `${km.toFixed(1).replace('.', ',')} km`;
}

export function formatDurationMinutes(totalMinutes: number): string {
  const mins = Math.max(1, Math.round(totalMinutes));
  if (mins < 60) {
    return `${mins} min`;
  }
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export function formatClockTime(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function calculatePolylineDistanceMeters(points: [number, number][]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += calculateDistanceMeters(
      points[i - 1][0],
      points[i - 1][1],
      points[i][0],
      points[i][1]
    );
  }
  return total;
}

export function calculateBearingDegrees(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function interpolateAlongShape(
  shape: [number, number][],
  progress: number
): { lat: number; lon: number; bearing: number } {
  if (shape.length === 0) {
    return { lat: 40.4168, lon: -3.7038, bearing: 0 };
  }
  if (shape.length === 1) {
    return { lat: shape[0][0], lon: shape[0][1], bearing: 0 };
  }

  const clamped = Math.max(0, Math.min(1, progress));
  const segments: number[] = [];
  let total = 0;
  for (let i = 1; i < shape.length; i++) {
    const seg = calculateDistanceMeters(shape[i - 1][0], shape[i - 1][1], shape[i][0], shape[i][1]);
    segments.push(seg);
    total += seg;
  }
  if (total === 0) {
    return { lat: shape[0][0], lon: shape[0][1], bearing: 0 };
  }

  const target = clamped * total;
  let acc = 0;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (acc + seg >= target || i === segments.length - 1) {
      const ratio = seg > 0 ? Math.max(0, Math.min(1, (target - acc) / seg)) : 0;
      const p1 = shape[i];
      const p2 = shape[i + 1];
      return {
        lat: p1[0] + (p2[0] - p1[0]) * ratio,
        lon: p1[1] + (p2[1] - p1[1]) * ratio,
        bearing: calculateBearingDegrees(p1[0], p1[1], p2[0], p2[1]),
      };
    }
    acc += seg;
  }

  const last = shape[shape.length - 1];
  return { lat: last[0], lon: last[1], bearing: 0 };
}
