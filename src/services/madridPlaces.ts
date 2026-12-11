import type { RailStation, RenfeStaticDataset, RoutePoint } from '../types/rail';

const ALLOWED_MADRID_SERVICES = new Set(['cercanias', 'metro', 'metro_ligero']);

export interface MadridPlaceSuggestion {
  id: string;
  point: RoutePoint;
  kindLabel: string;
}

const OFFLINE_MADRID_PLACES: Array<{ label: string; subtitle: string; lat: number; lon: number }> = [
  { label: 'Puerta del Sol', subtitle: 'Centro, Madrid', lat: 40.4169, lon: -3.7035 },
  { label: 'Gran Vía, 32', subtitle: 'Centro, Madrid', lat: 40.4202, lon: -3.7058 },
  { label: 'Plaza Mayor', subtitle: 'Centro, Madrid', lat: 40.4155, lon: -3.7074 },
  { label: 'Plaza de España', subtitle: 'Moncloa-Aravaca, Madrid', lat: 40.4234, lon: -3.7122 },
  { label: 'Plaza de Cibeles', subtitle: 'Retiro / Salamanca, Madrid', lat: 40.4193, lon: -3.6931 },
  { label: 'Parque del Retiro', subtitle: 'Puerta de Alcalá, Madrid', lat: 40.4198, lon: -3.6887 },
  { label: 'Paseo de la Castellana, 89', subtitle: 'AZCA · Tetuán, Madrid', lat: 40.4517, lon: -3.6919 },
  { label: 'Estadio Santiago Bernabéu', subtitle: 'Chamartín, Madrid', lat: 40.453, lon: -3.6883 },
  { label: 'Estadio Metropolitano', subtitle: 'San Blas-Canillejas, Madrid', lat: 40.4362, lon: -3.5995 },
  { label: 'Ciudad Universitaria', subtitle: 'Moncloa, Madrid', lat: 40.4436, lon: -3.7267 },
  { label: 'Aeropuerto T1-T2-T3', subtitle: 'Barajas, Madrid', lat: 40.4685, lon: -3.5698 },
  { label: 'Aeropuerto T4', subtitle: 'Barajas, Madrid', lat: 40.4918, lon: -3.5931 },
  { label: 'IFEMA Madrid', subtitle: 'Feria de Madrid, Madrid', lat: 40.4666, lon: -3.6164 },
  { label: 'Hospital Universitario La Paz', subtitle: 'Fuencarral-El Pardo, Madrid', lat: 40.481, lon: -3.6869 },
  { label: 'Hospital 12 de Octubre', subtitle: 'Usera, Madrid', lat: 40.3761, lon: -3.6967 },
  { label: 'Barrio de Salamanca (Goya)', subtitle: 'Salamanca, Madrid', lat: 40.4244, lon: -3.6758 },
  { label: 'Calle de Alcalá, 200', subtitle: 'Ventas · Ciudad Lineal, Madrid', lat: 40.4307, lon: -3.6637 },
  { label: 'Calle de Fuencarral, 100', subtitle: 'Chamberí, Madrid', lat: 40.4281, lon: -3.702 },
  { label: 'Campus de Somosaguas', subtitle: 'Pozuelo de Alarcón, Madrid', lat: 40.4342, lon: -3.7966 },
  { label: 'Getafe Centro', subtitle: 'Getafe, Madrid', lat: 40.3082, lon: -3.7327 },
  { label: 'Leganés Centro', subtitle: 'Leganés, Madrid', lat: 40.3289, lon: -3.7635 },
  { label: 'Móstoles Centro', subtitle: 'Móstoles, Madrid', lat: 40.3231, lon: -3.8648 },
  { label: 'Alcorcón Centro', subtitle: 'Alcorcón, Madrid', lat: 40.3497, lon: -3.8286 },
  { label: 'Fuenlabrada Centro', subtitle: 'Fuenlabrada, Madrid', lat: 40.2839, lon: -3.7942 },
  { label: 'Alcalá de Henares', subtitle: 'Centro, Alcalá de Henares', lat: 40.4819, lon: -3.3635 },
  { label: 'Pozuelo de Alarcón', subtitle: 'Centro, Pozuelo de Alarcón', lat: 40.4357, lon: -3.8134 },
  { label: 'Boadilla del Monte', subtitle: 'Centro, Boadilla del Monte', lat: 40.4051, lon: -3.8768 },
  { label: 'Majadahonda', subtitle: 'Centro, Majadahonda', lat: 40.4728, lon: -3.8716 },
  { label: 'Las Rozas', subtitle: 'Centro, Las Rozas de Madrid', lat: 40.4929, lon: -3.8737 },
  { label: 'Tres Cantos', subtitle: 'Centro, Tres Cantos', lat: 40.6009, lon: -3.7081 },
  { label: 'Colmenar Viejo', subtitle: 'Centro, Colmenar Viejo', lat: 40.6592, lon: -3.7664 },
  { label: 'Aranjuez', subtitle: 'Centro, Aranjuez', lat: 40.031, lon: -3.6025 },
];

function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function getMadridStations(dataset: RenfeStaticDataset | null): RailStation[] {
  if (!dataset) return [];
  return dataset.stations.filter(
    (s) =>
      s.nucleo === 'Madrid' &&
      s.services.some((srv) => ALLOWED_MADRID_SERVICES.has(srv))
  );
}

export function searchLocalMadridPlaces(
  query: string,
  dataset: RenfeStaticDataset | null,
  limit = 7
): MadridPlaceSuggestion[] {
  const q = normalizeText(query);
  const stations = getMadridStations(dataset);

  if (!q) {
    return stations.slice(0, 5).map((st) => ({
      id: `st-${st.id}`,
      kindLabel: 'Estación',
      point: {
        label: st.name,
        subtitle: `Estación · ${st.code}`,
        lat: st.lat,
        lon: st.lon,
        stationId: st.id,
        source: 'station',
      },
    }));
  }

  const results: MadridPlaceSuggestion[] = [];

  for (const st of stations) {
    if (normalizeText(st.name).includes(q) || normalizeText(st.code).includes(q)) {
      results.push({
        id: `st-${st.id}`,
        kindLabel: 'Estación',
        point: {
          label: st.name,
          subtitle: `Estación · ${st.code}`,
          lat: st.lat,
          lon: st.lon,
          stationId: st.id,
          source: 'station',
        },
      });
    }
    if (results.length >= limit) break;
  }

  for (const poi of OFFLINE_MADRID_PLACES) {
    if (normalizeText(poi.label).includes(q) || normalizeText(poi.subtitle).includes(q)) {
      results.push({
        id: `poi-${poi.label}`,
        kindLabel: 'Lugar / Calle',
        point: {
          label: poi.label,
          subtitle: poi.subtitle,
          lat: poi.lat,
          lon: poi.lon,
          source: 'address',
        },
      });
    }
    if (results.length >= limit) break;
  }

  return results.slice(0, limit);
}

interface NominatimItem {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  address?: {
    road?: string;
    house_number?: string;
    suburb?: string;
    neighbourhood?: string;
    city?: string;
    town?: string;
    municipality?: string;
  };
}

export async function searchOnlineMadridStreets(
  query: string,
  signal?: AbortSignal
): Promise<MadridPlaceSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return [];
  if (typeof navigator !== 'undefined' && !navigator.onLine) return [];

  const params = new URLSearchParams({
    format: 'jsonv2',
    addressdetails: '1',
    limit: '5',
    countrycodes: 'es',
    viewbox: '-4.58,41.17,-3.05,39.88',
    bounded: '1',
    'accept-language': 'es',
    q: `${trimmed}, Madrid`,
  });

  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
      signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const items = (await res.json()) as NominatimItem[];
    if (!Array.isArray(items)) return [];

    return items
      .map((item): MadridPlaceSuggestion | null => {
        const lat = Number(item.lat);
        const lon = Number(item.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        const addr = item.address;
        const streetLine = addr?.road
          ? addr.house_number
            ? `${addr.road}, ${addr.house_number}`
            : addr.road
          : item.display_name.split(',')[0].trim();
        const locality =
          addr?.suburb ??
          addr?.neighbourhood ??
          addr?.city ??
          addr?.town ??
          addr?.municipality ??
          'Madrid';

        return {
          id: `nom-${item.place_id}`,
          kindLabel: 'Calle / Dirección',
          point: {
            label: streetLine,
            subtitle: locality,
            lat,
            lon,
            source: 'address',
          },
        };
      })
      .filter((x): x is MadridPlaceSuggestion => x !== null);
  } catch {
    return [];
  }
}

export async function reverseGeocodeMadridPoint(
  lat: number,
  lon: number
): Promise<string | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
  try {
    const params = new URLSearchParams({
      format: 'jsonv2',
      lat: lat.toFixed(6),
      lon: lon.toFixed(6),
      zoom: '17',
      'accept-language': 'es',
    });
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?${params.toString()}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      name?: string;
      address?: { road?: string; house_number?: string; suburb?: string; city?: string; town?: string };
    };
    if (data.address?.road) {
      const road = data.address.house_number
        ? `${data.address.road}, ${data.address.house_number}`
        : data.address.road;
      const area = data.address.suburb ?? data.address.city ?? data.address.town;
      return area ? `${road} (${area})` : road;
    }
    return data.name ?? null;
  } catch {
    return null;
  }
}
