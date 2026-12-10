import type {
  ActiveTrainDetail,
  CercaniasNucleo,
  Direction,
  RailLine,
  RailScheduleTemplate,
  RailStation,
  RealtimeSnapshot,
  RenfeStaticDataset,
  RtAlert,
  RtVehiclePosition,
  ServiceFilter,
  StationDeparture,
  TrainStopTimeline,
} from '../types/rail';
import {
  calculateDistanceMeters,
  interpolateAlongShape,
} from '../utils/geo';

function buildDateForDayOffset(baseNow: Date, dayOffset: number, minutesOfDay: number): Date {
  const d = new Date(baseNow);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + dayOffset);
  d.setMinutes(minutesOfDay);
  return d;
}

function expandOccurrencesForDay(
  tpl: RailScheduleTemplate,
  baseNow: Date,
  dayOffset: number
): Array<{ tripId: string; trainNumber: string; startTime: Date }> {
  const items: Array<{ tripId: string; trainNumber: string; startTime: Date }> = [];
  const headway = Math.max(5, tpl.headwayMin);
  let seq = 1;
  for (let min = tpl.firstDepartureMin; min <= tpl.lastDepartureMin; min += headway) {
    const startTime = buildDateForDayOffset(baseNow, dayOffset, min);
    const numStr = String(seq).padStart(3, '0');
    const dayTag = dayOffset === 0 ? 'D0' : dayOffset > 0 ? 'D1' : 'Dm1';
    const tripId = `${tpl.id}__${dayTag}__${min}`;
    const trainNumber = `${tpl.trainPrefix}-${numStr}`;
    items.push({ tripId, trainNumber, startTime });
    seq++;
  }
  return items;
}

function findMatchingTripUpdate(
  realtime: RealtimeSnapshot | null,
  tripId: string,
  trainNumber: string,
  line: RailLine
) {
  if (!realtime || !realtime.isLive) return undefined;
  const direct = realtime.tripUpdates.get(tripId);
  if (direct) return direct;

  const lineCodeCompact = line.code.replace('-', '').toLowerCase();
  for (const tu of realtime.tripUpdates.values()) {
    if (tu.trainNumber && tu.trainNumber === trainNumber) return tu;
    if (
      tu.routeId &&
      (tu.routeId === line.id ||
        tu.routeId.toLowerCase().endsWith(lineCodeCompact)) &&
      tu.tripId === tripId
    ) {
      return tu;
    }
  }
  return undefined;
}

export function getStationDepartures(
  dataset: RenfeStaticDataset,
  stationId: string,
  realtime: RealtimeSnapshot | null,
  now = new Date(),
  limit = 16
): StationDeparture[] {
  const lineMap = new Map(dataset.lines.map((l) => [l.id, l]));
  const stationObj = dataset.stations.find((s) => s.id === stationId);
  const stationCode = stationObj?.code;
  const departures: StationDeparture[] = [];
  const nowMs = now.getTime();
  const windowEndMs = nowMs + 4 * 60 * 60 * 1000;

  for (const tpl of dataset.schedules) {
    const stopIdx = tpl.stopOffsets.findIndex((s) => s.stationId === stationId);
    if (stopIdx === -1) continue;
    // Skip final terminus (no onward departures) unless it's the only stop
    if (stopIdx === tpl.stopOffsets.length - 1) continue;

    const stop = tpl.stopOffsets[stopIdx];
    const line = lineMap.get(tpl.lineId);
    if (!line) continue;

    for (const dayOffset of [0, 1]) {
      const occurrences = expandOccurrencesForDay(tpl, now, dayOffset);
      for (const occ of occurrences) {
        const scheduledMs = occ.startTime.getTime() + stop.offsetMin * 60000;
        if (scheduledMs < nowMs - 15 * 60000 || scheduledMs > windowEndMs) continue;

        const tu = findMatchingTripUpdate(realtime, occ.tripId, occ.trainNumber, line);
        const stopTu = tu?.stopTimeUpdates.find(
          (s) => s.stopId === stationId || (stationCode && s.stopId === stationCode)
        );
        const delaySec =
          stopTu?.departureDelaySec ?? stopTu?.arrivalDelaySec ?? tu?.delaySec ?? 0;
        const delayMinutes = Math.max(0, Math.round(delaySec / 60));

        const estimatedMs = stopTu?.departureTimeEpoch
          ? stopTu.departureTimeEpoch * 1000
          : scheduledMs + delayMinutes * 60000;

        if (estimatedMs < nowMs - 60000) continue;

        const minutesRemaining = Math.max(0, Math.round((estimatedMs - nowMs) / 60000));
        const isRealtime = Boolean(tu);

        departures.push({
          tripId: occ.tripId,
          trainNumber: occ.trainNumber,
          lineId: line.id,
          lineCode: line.code,
          lineName: line.name,
          service: line.service,
          direction: tpl.direction,
          headsign: tpl.headsign,
          stationId,
          scheduledTime: new Date(scheduledMs),
          estimatedTime: new Date(estimatedMs),
          delayMinutes,
          platform: stopTu?.platform ?? stop.platform ?? tpl.platform,
          isRealtime,
          isImminent: minutesRemaining <= 2,
          minutesRemaining,
        });
      }
    }
  }

  departures.sort((a, b) => a.estimatedTime.getTime() - b.estimatedTime.getTime());
  return departures.slice(0, limit);
}

export function getActiveTrainDetail(
  dataset: RenfeStaticDataset,
  tripId: string,
  realtime: RealtimeSnapshot | null,
  now = new Date()
): ActiveTrainDetail | null {
  const parts = tripId.split('__');
  if (parts.length !== 3) {
    // Try matching live vehicle trip directly onto first matching line schedule
    const liveVehicle = realtime?.vehicles.find((v) => v.tripId === tripId);
    if (!liveVehicle) return null;
    const line =
      dataset.lines.find((l) => l.id === liveVehicle.routeId) ?? dataset.lines[0];
    if (!line) return null;
    const tpl = dataset.schedules.find((s) => s.lineId === line.id);
    if (!tpl) return null;
    return buildTrainDetailFromTemplate(
      dataset,
      tpl,
      tripId,
      liveVehicle.trainNumber ?? tripId,
      new Date(now.getTime() - 10 * 60000),
      realtime,
      now
    );
  }

  const [tplId, dayTag, minStr] = parts;
  const tpl = dataset.schedules.find((s) => s.id === tplId);
  if (!tpl) return null;

  const dayOffset = dayTag === 'D1' ? 1 : dayTag === 'Dm1' ? -1 : 0;
  const startMin = Number(minStr);
  const startTime = buildDateForDayOffset(now, dayOffset, startMin);

  const occ = expandOccurrencesForDay(tpl, now, dayOffset).find((o) => o.tripId === tripId);
  const trainNumber = occ?.trainNumber ?? `${tpl.trainPrefix}-101`;

  return buildTrainDetailFromTemplate(
    dataset,
    tpl,
    tripId,
    trainNumber,
    startTime,
    realtime,
    now
  );
}

function buildTrainDetailFromTemplate(
  dataset: RenfeStaticDataset,
  tpl: RailScheduleTemplate,
  tripId: string,
  trainNumber: string,
  startTime: Date,
  realtime: RealtimeSnapshot | null,
  now: Date
): ActiveTrainDetail | null {
  const line = dataset.lines.find((l) => l.id === tpl.lineId);
  if (!line) return null;
  const stationMap = new Map(dataset.stations.map((s) => [s.id, s]));

  const tu = findMatchingTripUpdate(realtime, tripId, trainNumber, line);
  const liveVehicle = realtime?.vehicles.find(
    (v) => v.tripId === tripId || v.trainNumber === trainNumber
  );

  const baseDelayMin = tu?.delaySec ? Math.max(0, Math.round(tu.delaySec / 60)) : 0;
  const nowMs = now.getTime();

  let foundNext = false;
  const stops: TrainStopTimeline[] = [];

  for (const stop of tpl.stopOffsets) {
    const station = stationMap.get(stop.stationId);
    if (!station) continue;

    const stopTu = tu?.stopTimeUpdates.find(
      (s) => s.stopId === stop.stationId || s.stopId === station.code
    );
    const delaySec =
      stopTu?.arrivalDelaySec ?? stopTu?.departureDelaySec ?? tu?.delaySec ?? 0;
    const delayMinutes = Math.max(0, Math.round(delaySec / 60));

    const scheduledTime = new Date(startTime.getTime() + stop.offsetMin * 60000);
    const estimatedTime = stopTu?.arrivalTimeEpoch
      ? new Date(stopTu.arrivalTimeEpoch * 1000)
      : new Date(scheduledTime.getTime() + delayMinutes * 60000);

    let status: TrainStopTimeline['status'] = 'pending';
    if (estimatedTime.getTime() <= nowMs) {
      status = 'passed';
    } else if (!foundNext) {
      status = 'next';
      foundNext = true;
    }

    stops.push({
      stationId: station.id,
      stationName: station.name,
      stationCode: station.code,
      lat: station.lat,
      lon: station.lon,
      scheduledTime,
      estimatedTime,
      delayMinutes,
      platform: stopTu?.platform ?? stop.platform ?? tpl.platform,
      status,
      offsetMin: stop.offsetMin,
    });
  }

  if (stops.length === 0) return null;

  const firstMs = stops[0].estimatedTime.getTime();
  const lastMs = stops[stops.length - 1].estimatedTime.getTime();
  const span = Math.max(1, lastMs - firstMs);
  const rawProgress = (nowMs - firstMs) / span;
  const progressClamped = Math.max(0, Math.min(1, rawProgress));
  const progressPercent = Math.round(progressClamped * 100);

  const shape = tpl.direction === 'ida' ? line.shapeIda : line.shapeVuelta;
  const interpolated = interpolateAlongShape(shape, progressClamped);

  return {
    tripId,
    trainNumber,
    line,
    service: line.service,
    direction: tpl.direction,
    headsign: tpl.headsign,
    delayMinutes: baseDelayMin,
    isRealtime: Boolean(tu || liveVehicle),
    progressPercent,
    currentLat: liveVehicle?.lat ?? interpolated.lat,
    currentLon: liveVehicle?.lon ?? interpolated.lon,
    bearing: liveVehicle?.bearing ?? interpolated.bearing,
    speedKmh: liveVehicle?.speedKmh ?? Math.round(line.avgSpeedKmh * 0.85),
    stops,
  };
}

export function getActiveVehiclesForLine(
  dataset: RenfeStaticDataset,
  lineId: string,
  realtime: RealtimeSnapshot | null,
  now = new Date()
): RtVehiclePosition[] {
  if (realtime?.isLive && realtime.vehicles.length > 0) {
    const liveMatches = realtime.vehicles.filter((v) => v.routeId === lineId);
    if (liveMatches.length > 0) return liveMatches;
  }

  const line = dataset.lines.find((l) => l.id === lineId);
  if (!line) return [];

  const nowMs = now.getTime();
  const results: RtVehiclePosition[] = [];

  for (const tpl of dataset.schedules) {
    if (tpl.lineId !== lineId || tpl.stopOffsets.length < 2) continue;
    const lastOffset = tpl.stopOffsets[tpl.stopOffsets.length - 1].offsetMin;
    const occurrences = expandOccurrencesForDay(tpl, now, 0);

    for (const occ of occurrences) {
      const startMs = occ.startTime.getTime();
      const endMs = startMs + lastOffset * 60000;
      if (nowMs >= startMs && nowMs <= endMs) {
        const progress = (nowMs - startMs) / Math.max(1, endMs - startMs);
        const shape = tpl.direction === 'ida' ? line.shapeIda : line.shapeVuelta;
        const pos = interpolateAlongShape(shape, progress);
        results.push({
          id: occ.tripId,
          tripId: occ.tripId,
          routeId: line.id,
          trainNumber: occ.trainNumber,
          label: `${line.code} · ${tpl.headsign}`,
          lat: pos.lat,
          lon: pos.lon,
          bearing: pos.bearing,
          speedKmh: Math.round(line.avgSpeedKmh * 0.88),
          timestamp: Math.floor(nowMs / 1000),
          service: line.service,
        });
      }
    }
  }

  return results;
}

export interface LineTripCalculation {
  fromStation: RailStation;
  toStation: RailStation;
  direction: Direction;
  intermediateStops: number;
  totalStops: number;
  distanceMeters: number;
  estimatedMinutes: number;
  segmentStationIds: string[];
}

export function calculateLineTrip(
  dataset: RenfeStaticDataset,
  line: RailLine,
  direction: Direction,
  fromStationId: string,
  toStationId: string
): LineTripCalculation | null {
  const orderedIds = direction === 'ida' ? line.stationsIda : line.stationsVuelta;
  const fromIdx = orderedIds.indexOf(fromStationId);
  const toIdx = orderedIds.indexOf(toStationId);
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return null;

  const start = Math.min(fromIdx, toIdx);
  const end = Math.max(fromIdx, toIdx);
  const effectiveDirection: Direction =
    fromIdx < toIdx ? direction : direction === 'ida' ? 'vuelta' : 'ida';

  const stationMap = new Map(dataset.stations.map((s) => [s.id, s]));
  const fromStation = stationMap.get(fromStationId);
  const toStation = stationMap.get(toStationId);
  if (!fromStation || !toStation) return null;

  const segmentIds = orderedIds.slice(start, end + 1);
  if (fromIdx > toIdx) {
    segmentIds.reverse();
  }

  let distanceMeters = 0;
  for (let i = 1; i < segmentIds.length; i++) {
    const s1 = stationMap.get(segmentIds[i - 1]);
    const s2 = stationMap.get(segmentIds[i]);
    if (s1 && s2) {
      distanceMeters += calculateDistanceMeters(s1.lat, s1.lon, s2.lat, s2.lon);
    }
  }

  // Factor rail curvature (1.14x geodesic) and stop dwell times
  const railDistanceMeters = distanceMeters * 1.14;
  const tpl = dataset.schedules.find(
    (s) => s.lineId === line.id && s.direction === effectiveDirection
  );

  let estimatedMinutes = Math.max(
    2,
    Math.round((railDistanceMeters / 1000 / Math.max(35, line.avgSpeedKmh)) * 60 + (segmentIds.length - 1) * 1.2)
  );

  if (tpl) {
    const o1 = tpl.stopOffsets.find((o) => o.stationId === fromStationId);
    const o2 = tpl.stopOffsets.find((o) => o.stationId === toStationId);
    if (o1 && o2 && o2.offsetMin > o1.offsetMin) {
      estimatedMinutes = o2.offsetMin - o1.offsetMin;
    }
  }

  return {
    fromStation,
    toStation,
    direction: effectiveDirection,
    intermediateStops: Math.max(0, segmentIds.length - 2),
    totalStops: segmentIds.length,
    distanceMeters: railDistanceMeters,
    estimatedMinutes,
    segmentStationIds: segmentIds,
  };
}

export function filterStationsAndLines(
  dataset: RenfeStaticDataset,
  serviceFilter: ServiceFilter,
  nucleo: CercaniasNucleo
): { stations: RailStation[]; lines: RailLine[] } {
  const lines = dataset.lines.filter((line) => {
    if (serviceFilter !== 'all' && line.service !== serviceFilter) return false;
    if (nucleo !== 'Todos' && line.service === 'cercanias' && line.nucleo !== nucleo) {
      return false;
    }
    if (nucleo !== 'Todos' && serviceFilter === 'cercanias' && line.nucleo !== nucleo) {
      return false;
    }
    return true;
  });

  const stations = dataset.stations.filter((station) => {
    if (serviceFilter !== 'all' && !station.services.includes(serviceFilter)) {
      return false;
    }
    if (nucleo !== 'Todos') {
      if (serviceFilter === 'cercanias') {
        return station.nucleo === nucleo;
      }
      if (serviceFilter === 'all') {
        // Show stations in selected nucleo OR major intermodal hubs if MD/AVE are also active
        return station.nucleo === nucleo || station.services.includes('alta_velocidad');
      }
    }
    return true;
  });

  return { stations, lines };
}

export function filterAlerts(
  alerts: RtAlert[],
  dataset: RenfeStaticDataset,
  selectedLineId: string | null,
  nucleo: CercaniasNucleo
): RtAlert[] {
  if (alerts.length === 0) return [];

  const stationById = new Map(dataset.stations.map((s) => [s.id, s]));

  return alerts.filter((alert) => {
    if (selectedLineId) {
      if (alert.routeIds.length === 0 && alert.stopIds.length === 0) return true;
      const line = dataset.lines.find((l) => l.id === selectedLineId);
      const compactCode = line?.code.replace('-', '').toLowerCase();
      if (
        alert.routeIds.some(
          (rid) =>
            rid === selectedLineId ||
            (compactCode && rid.toLowerCase().endsWith(compactCode))
        )
      ) {
        return true;
      }
      if (
        line &&
        alert.stopIds.some((sid) => {
          return line.stationsIda.some((stId) => {
            const st = stationById.get(stId);
            return stId === sid || st?.code === sid;
          });
        })
      ) {
        return true;
      }
      return false;
    }

    if (nucleo !== 'Todos') {
      if (alert.routeIds.length === 0 && alert.stopIds.length === 0) return true;
      const nucleoLines = dataset.lines.filter((l) => l.nucleo === nucleo);
      const nucleoLineIds = new Set(nucleoLines.map((l) => l.id));
      const nucleoLineCodes = nucleoLines.map((l) => l.code.replace('-', '').toLowerCase());

      const nucleoStations = dataset.stations.filter((s) => s.nucleo === nucleo);
      const nucleoStationRefs = new Set<string>();
      for (const s of nucleoStations) {
        nucleoStationRefs.add(s.id);
        nucleoStationRefs.add(s.code);
      }

      return (
        alert.routeIds.some(
          (rid) =>
            nucleoLineIds.has(rid) ||
            nucleoLineCodes.some((code) => rid.toLowerCase().endsWith(code))
        ) || alert.stopIds.some((sid) => nucleoStationRefs.has(sid))
      );
    }

    return true;
  });
}
