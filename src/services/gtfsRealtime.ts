import type {
  RealtimeSnapshot,
  RtAlert,
  RtStopTimeUpdate,
  RtTripUpdate,
  RtVehiclePosition,
  ServiceType,
} from '../types/rail';

const REQUEST_TIMEOUT_MS = 4000;

function getProxyBaseUrl(): string {
  const raw = import.meta.env.VITE_RENFE_PROXY_URL as string | undefined;
  return (raw ?? '').trim().replace(/\/+$/, '');
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
      },
    });
    if (!response.ok) {
      throw new Error(`Proxy HTTP ${response.status}`);
    }
    return (await response.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

interface RawTranslatedString {
  translation?: Array<{ text?: string; language?: string }>;
}

interface RawGtfsEntity {
  id?: string;
  vehicle?: {
    trip?: { tripId?: string; trip_id?: string; routeId?: string; route_id?: string };
    vehicle?: { id?: string; label?: string };
    position?: { latitude?: number; longitude?: number; bearing?: number; speed?: number };
    currentStopSequence?: number;
    current_stop_sequence?: number;
    currentStatus?: 'IN_TRANSIT_TO' | 'STOPPED_AT' | 'INCOMING_AT';
    current_status?: 'IN_TRANSIT_TO' | 'STOPPED_AT' | 'INCOMING_AT';
    stopId?: string;
    stop_id?: string;
    timestamp?: number | string;
  };
  tripUpdate?: RawTripUpdatePayload;
  trip_update?: RawTripUpdatePayload;
  alert?: {
    headerText?: RawTranslatedString;
    header_text?: RawTranslatedString;
    descriptionText?: RawTranslatedString;
    description_text?: RawTranslatedString;
    cause?: string;
    effect?: string;
    informedEntity?: Array<{ routeId?: string; route_id?: string; stopId?: string; stop_id?: string }>;
    informed_entity?: Array<{ routeId?: string; route_id?: string; stopId?: string; stop_id?: string }>;
    activePeriod?: Array<{ start?: number; end?: number }>;
    active_period?: Array<{ start?: number; end?: number }>;
  };
}

interface RawTripUpdatePayload {
  trip?: { tripId?: string; trip_id?: string; routeId?: string; route_id?: string };
  vehicle?: { id?: string; label?: string };
  delay?: number;
  timestamp?: number | string;
  stopTimeUpdate?: Array<RawStopTimeUpdatePayload>;
  stop_time_update?: Array<RawStopTimeUpdatePayload>;
}

interface RawStopTimeUpdatePayload {
  stopSequence?: number;
  stop_sequence?: number;
  stopId?: string;
  stop_id?: string;
  arrival?: { delay?: number; time?: number | string };
  departure?: { delay?: number; time?: number | string };
  platform?: string;
}

interface RawFeedResponse {
  entity?: RawGtfsEntity[];
  header?: { timestamp?: number | string };
}

function extractTranslation(str?: RawTranslatedString): string {
  const translations = str?.translation;
  if (!translations || translations.length === 0) return '';
  const es = translations.find((t) => t.language?.toLowerCase().startsWith('es'));
  return (es?.text ?? translations[0]?.text ?? '').trim();
}

function parseEpoch(val?: number | string): number | undefined {
  if (val === undefined || val === null) return undefined;
  const n = typeof val === 'string' ? Number(val) : val;
  return Number.isFinite(n) ? n : undefined;
}

function parseVehicles(feed: RawFeedResponse | null, serviceHint: ServiceType): RtVehiclePosition[] {
  if (!feed?.entity) return [];
  const results: RtVehiclePosition[] = [];

  for (const entity of feed.entity) {
    const v = entity.vehicle;
    if (!v?.position?.latitude || !v?.position?.longitude) continue;

    const tripId = v.trip?.tripId ?? v.trip?.trip_id ?? entity.id ?? '';
    if (!tripId) continue;

    const routeId = v.trip?.routeId ?? v.trip?.route_id;
    const rawSpeed = v.position.speed;
    const speedKmh =
      typeof rawSpeed === 'number' && Number.isFinite(rawSpeed)
        ? Math.round(rawSpeed > 120 ? rawSpeed : rawSpeed * 3.6)
        : undefined;

    results.push({
      id: entity.id ?? v.vehicle?.id ?? tripId,
      tripId,
      routeId,
      trainNumber: v.vehicle?.label ?? v.vehicle?.id ?? tripId,
      label: v.vehicle?.label,
      lat: v.position.latitude,
      lon: v.position.longitude,
      bearing: v.position.bearing,
      speedKmh,
      currentStopSequence: v.currentStopSequence ?? v.current_stop_sequence,
      stopId: v.stopId ?? v.stop_id,
      currentStatus: v.currentStatus ?? v.current_status,
      timestamp: parseEpoch(v.timestamp) ?? Math.floor(Date.now() / 1000),
      service: serviceHint,
    });
  }

  return results;
}

function parseTripUpdates(
  feed: RawFeedResponse | null,
  target: Map<string, RtTripUpdate>
): void {
  if (!feed?.entity) return;

  for (const entity of feed.entity) {
    const tu = entity.tripUpdate ?? entity.trip_update;
    if (!tu) continue;

    const tripId = tu.trip?.tripId ?? tu.trip?.trip_id ?? entity.id ?? '';
    if (!tripId) continue;

    const rawStops = tu.stopTimeUpdate ?? tu.stop_time_update ?? [];
    const stopTimeUpdates: RtStopTimeUpdate[] = rawStops.map((s) => ({
      stopId: s.stopId ?? s.stop_id ?? '',
      stopSequence: s.stopSequence ?? s.stop_sequence,
      arrivalDelaySec: s.arrival?.delay,
      departureDelaySec: s.departure?.delay,
      arrivalTimeEpoch: parseEpoch(s.arrival?.time),
      departureTimeEpoch: parseEpoch(s.departure?.time),
      platform: s.platform,
    }));

    const firstStopDelay =
      stopTimeUpdates.find((s) => typeof s.departureDelaySec === 'number')?.departureDelaySec ??
      stopTimeUpdates.find((s) => typeof s.arrivalDelaySec === 'number')?.arrivalDelaySec;

    target.set(tripId, {
      tripId,
      routeId: tu.trip?.routeId ?? tu.trip?.route_id,
      trainNumber: tu.vehicle?.label ?? tu.vehicle?.id,
      delaySec: tu.delay ?? firstStopDelay,
      stopTimeUpdates,
      timestamp: parseEpoch(tu.timestamp),
    });
  }
}

function parseAlerts(feed: RawFeedResponse | null): RtAlert[] {
  if (!feed?.entity) return [];
  const results: RtAlert[] = [];

  for (const entity of feed.entity) {
    const a = entity.alert;
    if (!a) continue;

    const headerText = extractTranslation(a.headerText ?? a.header_text);
    const descriptionText = extractTranslation(a.descriptionText ?? a.description_text);
    if (!headerText && !descriptionText) continue;

    const informed = a.informedEntity ?? a.informed_entity ?? [];
    const routeIds = informed
      .map((item) => item.routeId ?? item.route_id)
      .filter((v): v is string => Boolean(v));
    const stopIds = informed
      .map((item) => item.stopId ?? item.stop_id)
      .filter((v): v is string => Boolean(v));

    const periods = a.activePeriod ?? a.active_period ?? [];
    const firstPeriod = periods[0];

    results.push({
      id: entity.id ?? `alert-${results.length + 1}`,
      headerText: headerText || 'Aviso en el servicio ferroviario',
      descriptionText,
      cause: a.cause,
      effect: a.effect,
      routeIds,
      stopIds,
      nucleos: [],
      activeFrom: firstPeriod?.start,
      activeUntil: firstPeriod?.end,
    });
  }

  return results;
}

export async function fetchRealtimeSnapshot(): Promise<RealtimeSnapshot> {
  const proxyBase = getProxyBaseUrl();

  if (!proxyBase) {
    return {
      fetchedAt: Date.now(),
      isLive: false,
      proxyConfigured: false,
      proxyFailed: false,
      vehicles: [],
      tripUpdates: new Map(),
      alerts: [],
    };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      fetchedAt: Date.now(),
      isLive: false,
      proxyConfigured: true,
      proxyFailed: true,
      vehicles: [],
      tripUpdates: new Map(),
      alerts: [],
    };
  }

  const endpoints = [
    fetchJsonWithTimeout<RawFeedResponse>(`${proxyBase}/vehicle_positions.json`),
    fetchJsonWithTimeout<RawFeedResponse>(`${proxyBase}/trip_updates.json`),
    fetchJsonWithTimeout<RawFeedResponse>(`${proxyBase}/alerts.json`),
    fetchJsonWithTimeout<RawFeedResponse>(`${proxyBase}/vehicle_positions_LD.json`),
    fetchJsonWithTimeout<RawFeedResponse>(`${proxyBase}/trip_updates_LD.json`),
  ] as const;

  const settled = await Promise.allSettled(endpoints);

  const anySuccess = settled.some((res) => res.status === 'fulfilled');
  if (!anySuccess) {
    return {
      fetchedAt: Date.now(),
      isLive: false,
      proxyConfigured: true,
      proxyFailed: true,
      vehicles: [],
      tripUpdates: new Map(),
      alerts: [],
    };
  }

  const getValue = <T,>(idx: number): T | null => {
    const item = settled[idx];
    return item && item.status === 'fulfilled' ? (item.value as T) : null;
  };

  const vpCercanias = getValue<RawFeedResponse>(0);
  const tuCercanias = getValue<RawFeedResponse>(1);
  const alertsFeed = getValue<RawFeedResponse>(2);
  const vpLd = getValue<RawFeedResponse>(3);
  const tuLd = getValue<RawFeedResponse>(4);

  const vehicles = [
    ...parseVehicles(vpCercanias, 'cercanias'),
    ...parseVehicles(vpLd, 'alta_velocidad'),
  ];

  const tripUpdates = new Map<string, RtTripUpdate>();
  parseTripUpdates(tuCercanias, tripUpdates);
  parseTripUpdates(tuLd, tripUpdates);

  const alerts = parseAlerts(alertsFeed);

  return {
    fetchedAt: Date.now(),
    isLive: true,
    proxyConfigured: true,
    proxyFailed: false,
    vehicles,
    tripUpdates,
    alerts,
  };
}
