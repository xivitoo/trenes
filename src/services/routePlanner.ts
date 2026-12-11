import type {
  Direction,
  PlannedItinerary,
  RailLine,
  RailStation,
  RenfeStaticDataset,
  RouteLeg,
  RoutePoint,
  RouteTransitLeg,
  RouteWalkLeg,
} from '../types/rail';
import { calculateDistanceMeters, calculatePolylineDistanceMeters } from '../utils/geo';

type MadridService = 'cercanias' | 'metro' | 'metro_ligero';

const ALLOWED_SERVICES = new Set<string>(['cercanias', 'metro', 'metro_ligero']);
const PEDESTRIAN_DETOUR_FACTOR = 1.25;
const WALK_SPEED_M_PER_MIN = 72;
const MAX_INITIAL_WALK_M = 1500;
const FALLBACK_MAX_WALK_M = 4500;
const MAX_TRANSFER_WALK_M = 350;
const OPPOSITE_CURB_PAIR_MAX_M = 95;
const MAX_TRANSFERS = 2;

const MODE_WAIT_MINUTES: Record<MadridService, number> = {
  metro: 2.5,
  metro_ligero: 5,
  cercanias: 6,
};

interface DirectedPattern {
  patternId: string;
  lineId: string;
  lineCode: string;
  lineName: string;
  service: MadridService;
  direction: Direction;
  headsign: string;
  isCircular: boolean;
  stations: RailStation[];
  stationIndexMap: Map<string, number>;
  shape: [number, number][];
  avgSpeedKmh: number;
}

function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function isMadridEligibleService(s: string): s is MadridService {
  return ALLOWED_SERVICES.has(s);
}

function isNightOnlyLine(line: RailLine): boolean {
  const code = line.code.trim().toUpperCase();
  const name = line.name.trim().toUpperCase();
  return /^N\d+/.test(code) || /^NC\d*/.test(code) || name.includes('NOCTURN') || name.includes('BÚHO');
}

function isLineActiveAtHour(line: RailLine, now: Date): boolean {
  const hour = now.getHours();
  const isDaytime = hour >= 6 && hour < 23;
  if (isDaytime && isNightOnlyLine(line)) {
    return false;
  }
  return true;
}

/**
 * Computes signed lateral offset of point P relative to the closest segment of polyline S.
 * Using local meters (east, north):
 *   tangent = (vEast, vNorth), right-hand normal = (vNorth, -vEast)
 *   dot(offset, rightNormal) > 0 => point is on the right-hand curb of travel direction.
 */
function signedRightSideOffsetMeters(
  lat: number,
  lon: number,
  shape: [number, number][]
): { distSq: number; rightOffsetM: number } {
  if (shape.length < 2) return { distSq: Infinity, rightOffsetM: 0 };
  const cosLat = Math.cos((lat * Math.PI) / 180);
  const mPerLat = 111320;
  const mPerLon = 111320 * cosLat;

  let bestDistSq = Infinity;
  let bestRightOffset = 0;

  for (let i = 0; i < shape.length - 1; i++) {
    const [aLat, aLon] = shape[i];
    const [bLat, bLon] = shape[i + 1];

    const vx = (bLon - aLon) * mPerLon;
    const vy = (bLat - aLat) * mPerLat;
    const wx = (lon - aLon) * mPerLon;
    const wy = (lat - aLat) * mPerLat;
    const lenSq = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / lenSq));
    const projX = wx - t * vx;
    const projY = wy - t * vy;
    const distSq = projX * projX + projY * projY;

    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      const len = Math.sqrt(lenSq);
      // Right-hand perpendicular unit vector: (vy / len, -vx / len)
      bestRightOffset = (projX * vy - projY * vx) / len;
    }
  }

  return { distSq: bestDistSq, rightOffsetM: bestRightOffset };
}

/**
 * Separates opposite-curb stops on 2-way lines with geometry so each curbside stop
 * belongs ONLY to the direction that leaves it on the right side, preserving shared terminals.
 */
function filterCurbsideStopsByDirection(
  idaStations: RailStation[],
  vueltaStations: RailStation[],
  shapeIda: [number, number][],
  shapeVuelta: [number, number][]
): { ida: RailStation[]; vuelta: RailStation[] } {
  if (shapeIda.length < 2 || shapeVuelta.length < 2) {
    return { ida: idaStations, vuelta: vueltaStations };
  }

  const idaTerminalStart = idaStations[0]?.id;
  const idaTerminalEnd = idaStations[idaStations.length - 1]?.id;
  const vueltaTerminalStart = vueltaStations[0]?.id;
  const vueltaTerminalEnd = vueltaStations[vueltaStations.length - 1]?.id;
  const sharedTerminals = new Set(
    [idaTerminalStart, idaTerminalEnd, vueltaTerminalStart, vueltaTerminalEnd].filter(Boolean)
  );

  // Pair distinct facing stops on opposite curbs (same street, different station ID)
  const dropFromIda = new Set<string>();
  const dropFromVuelta = new Set<string>();

  for (const stA of idaStations) {
    if (sharedTerminals.has(stA.id)) continue;
    for (const stB of vueltaStations) {
      if (sharedTerminals.has(stB.id)) continue;
      if (stA.id === stB.id) continue;

      const dist = calculateDistanceMeters(stA.lat, stA.lon, stB.lat, stB.lon);
      const sameName = normalizeName(stA.name) === normalizeName(stB.name);
      if (dist <= OPPOSITE_CURB_PAIR_MAX_M || (sameName && dist <= 220)) {
        const offAOnIda = signedRightSideOffsetMeters(stA.lat, stA.lon, shapeIda).rightOffsetM;
        const offBOnIda = signedRightSideOffsetMeters(stB.lat, stB.lon, shapeIda).rightOffsetM;
        const offAOnVuelta = signedRightSideOffsetMeters(stA.lat, stA.lon, shapeVuelta).rightOffsetM;
        const offBOnVuelta = signedRightSideOffsetMeters(stB.lat, stB.lon, shapeVuelta).rightOffsetM;

        // If stA is clearly left-hand on Ida and stB is right-hand on Ida, swap/prune cleanly
        if (offAOnIda < -2 && offBOnIda > 2) {
          dropFromIda.add(stA.id);
        }
        if (offBOnVuelta < -2 && offAOnVuelta > 2) {
          dropFromVuelta.add(stB.id);
        }
      }
    }
  }

  const filteredIda = idaStations.filter((s) => !dropFromIda.has(s.id));
  const filteredVuelta = vueltaStations.filter((s) => !dropFromVuelta.has(s.id));

  return {
    ida: filteredIda.length >= 2 ? filteredIda : idaStations,
    vuelta: filteredVuelta.length >= 2 ? filteredVuelta : vueltaStations,
  };
}

/**
 * Fallback corridor grouping when no polyline geometry exists:
 * groups opposite-side stops so ordering stays consistent without mixing directions.
 */
function buildCorridorWithoutShape(
  idaStations: RailStation[],
  vueltaStations: RailStation[]
): { ida: RailStation[]; vuelta: RailStation[] } {
  const orderedIda: RailStation[] = [];
  const seen = new Set<string>();
  for (const st of idaStations) {
    if (!seen.has(st.id)) {
      seen.add(st.id);
      orderedIda.push(st);
    }
  }
  const orderedVuelta =
    vueltaStations.length >= 2 ? vueltaStations : [...orderedIda].reverse();
  return { ida: orderedIda, vuelta: orderedVuelta };
}

function buildDirectedPatterns(
  dataset: RenfeStaticDataset,
  now: Date
): { patterns: DirectedPattern[]; madridStations: RailStation[] } {
  const stationMap = new Map(dataset.stations.map((s) => [s.id, s]));
  const madridStations = dataset.stations.filter(
    (s) => s.nucleo === 'Madrid' && s.services.some(isMadridEligibleService)
  );

  const patterns: DirectedPattern[] = [];

  for (const line of dataset.lines) {
    if (line.nucleo !== 'Madrid' || !isMadridEligibleService(line.service)) continue;
    if (!isLineActiveAtHour(line, now)) continue;

    const rawIda = line.stationsIda
      .map((id) => stationMap.get(id))
      .filter((s): s is RailStation => Boolean(s));
    const rawVuelta = line.stationsVuelta
      .map((id) => stationMap.get(id))
      .filter((s): s is RailStation => Boolean(s));

    if (rawIda.length < 2) continue;

    const firstIda = rawIda[0];
    const lastIda = rawIda[rawIda.length - 1];
    const loopGap = calculateDistanceMeters(firstIda.lat, firstIda.lon, lastIda.lat, lastIda.lon);
    const isCircular =
      rawIda.length >= 6 && (firstIda.id === lastIda.id || loopGap <= 250);

    if (isCircular) {
      const cleanIda = firstIda.id === lastIda.id ? rawIda.slice(0, -1) : rawIda;
      const cleanVueltaSource = rawVuelta.length >= 6 ? rawVuelta : [...cleanIda].reverse();
      const cleanVuelta =
        cleanVueltaSource[0]?.id === cleanVueltaSource[cleanVueltaSource.length - 1]?.id
          ? cleanVueltaSource.slice(0, -1)
          : cleanVueltaSource;

      const shapeIda: [number, number][] =
        line.shapeIda.length >= 2
          ? [...line.shapeIda, line.shapeIda[0]]
          : [...cleanIda.map((s): [number, number] => [s.lat, s.lon]), [cleanIda[0].lat, cleanIda[0].lon]];
      const shapeVuelta: [number, number][] =
        line.shapeVuelta.length >= 2
          ? [...line.shapeVuelta, line.shapeVuelta[0]]
          : [
              ...cleanVuelta.map((s): [number, number] => [s.lat, s.lon]),
              [cleanVuelta[0].lat, cleanVuelta[0].lon],
            ];

      const mapIda = new Map<string, number>();
      cleanIda.forEach((s, idx) => {
        if (!mapIda.has(s.id)) mapIda.set(s.id, idx);
      });
      patterns.push({
        patternId: `${line.id}__ida`,
        lineId: line.id,
        lineCode: line.code,
        lineName: line.name,
        service: line.service,
        direction: 'ida',
        headsign: line.directionIdaLabel || 'Circular',
        isCircular: true,
        stations: cleanIda,
        stationIndexMap: mapIda,
        shape: shapeIda,
        avgSpeedKmh: line.avgSpeedKmh || 35,
      });

      const mapVuelta = new Map<string, number>();
      cleanVuelta.forEach((s, idx) => {
        if (!mapVuelta.has(s.id)) mapVuelta.set(s.id, idx);
      });
      patterns.push({
        patternId: `${line.id}__vuelta`,
        lineId: line.id,
        lineCode: line.code,
        lineName: line.name,
        service: line.service,
        direction: 'vuelta',
        headsign: line.directionVueltaLabel || 'Circular',
        isCircular: true,
        stations: cleanVuelta,
        stationIndexMap: mapVuelta,
        shape: shapeVuelta,
        avgSpeedKmh: line.avgSpeedKmh || 35,
      });
      continue;
    }

    const hasGeometry = line.shapeIda.length >= 2 && line.shapeVuelta.length >= 2;
    const { ida, vuelta } = hasGeometry
      ? filterCurbsideStopsByDirection(rawIda, rawVuelta, line.shapeIda, line.shapeVuelta)
      : buildCorridorWithoutShape(rawIda, rawVuelta);

    const mapIda = new Map<string, number>();
    ida.forEach((s, idx) => {
      if (!mapIda.has(s.id)) mapIda.set(s.id, idx);
    });
    patterns.push({
      patternId: `${line.id}__ida`,
      lineId: line.id,
      lineCode: line.code,
      lineName: line.name,
      service: line.service,
      direction: 'ida',
      headsign: line.directionIdaLabel || ida[ida.length - 1].name,
      isCircular: false,
      stations: ida,
      stationIndexMap: mapIda,
      shape:
        line.shapeIda.length >= 2
          ? line.shapeIda
          : ida.map((s): [number, number] => [s.lat, s.lon]),
      avgSpeedKmh: line.avgSpeedKmh || 38,
    });

    if (vuelta.length >= 2) {
      const mapVuelta = new Map<string, number>();
      vuelta.forEach((s, idx) => {
        if (!mapVuelta.has(s.id)) mapVuelta.set(s.id, idx);
      });
      patterns.push({
        patternId: `${line.id}__vuelta`,
        lineId: line.id,
        lineCode: line.code,
        lineName: line.name,
        service: line.service,
        direction: 'vuelta',
        headsign: line.directionVueltaLabel || vuelta[vuelta.length - 1].name,
        isCircular: false,
        stations: vuelta,
        stationIndexMap: mapVuelta,
        shape:
          line.shapeVuelta.length >= 2
            ? line.shapeVuelta
            : vuelta.map((s): [number, number] => [s.lat, s.lon]),
        avgSpeedKmh: line.avgSpeedKmh || 38,
      });
    }
  }

  return { patterns, madridStations };
}

function findNearestShapeIdx(shape: [number, number][], lat: number, lon: number): number {
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < shape.length; i++) {
    const d = calculateDistanceMeters(lat, lon, shape[i][0], shape[i][1]);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function extractSegmentCoords(
  pattern: DirectedPattern,
  boardIdx: number,
  alightIdx: number
): { pathCoords: [number, number][]; intermediateStops: string[]; stopCount: number } {
  const N = pattern.stations.length;
  const boardSt = pattern.stations[boardIdx];
  const alightSt = pattern.stations[alightIdx];

  const intermediateStops: string[] = [];
  if (!pattern.isCircular) {
    for (let i = boardIdx + 1; i < alightIdx; i++) {
      intermediateStops.push(pattern.stations[i].name);
    }
  } else {
    const steps = (alightIdx - boardIdx + N) % N;
    for (let k = 1; k < steps; k++) {
      intermediateStops.push(pattern.stations[(boardIdx + k) % N].name);
    }
  }

  const shape = pattern.shape;
  let sliced: [number, number][] = [];
  if (shape.length >= 2) {
    const sIdx = findNearestShapeIdx(shape, boardSt.lat, boardSt.lon);
    const eIdx = findNearestShapeIdx(shape, alightSt.lat, alightSt.lon);
    if (!pattern.isCircular && sIdx <= eIdx) {
      sliced = shape.slice(sIdx, eIdx + 1);
    } else if (pattern.isCircular) {
      if (sIdx <= eIdx && intermediateStops.length < N / 2) {
        sliced = shape.slice(sIdx, eIdx + 1);
      } else {
        // Wrap around loop end -> start
        sliced = [...shape.slice(sIdx), ...shape.slice(0, eIdx + 1)];
      }
    }
  }

  if (sliced.length < 2) {
    const stationPts: [number, number][] = [[boardSt.lat, boardSt.lon]];
    if (!pattern.isCircular) {
      for (let i = boardIdx + 1; i <= alightIdx; i++) {
        stationPts.push([pattern.stations[i].lat, pattern.stations[i].lon]);
      }
    } else {
      const steps = (alightIdx - boardIdx + N) % N;
      for (let k = 1; k <= steps; k++) {
        const st = pattern.stations[(boardIdx + k) % N];
        stationPts.push([st.lat, st.lon]);
      }
    }
    sliced = stationPts;
  } else {
    sliced = [
      [boardSt.lat, boardSt.lon],
      ...sliced.slice(1, -1),
      [alightSt.lat, alightSt.lon],
    ];
  }

  return {
    pathCoords: sliced,
    intermediateStops,
    stopCount: intermediateStops.length + 1,
  };
}

function buildWalkLeg(
  fromLabel: string,
  toLabel: string,
  fromCoords: [number, number],
  toCoords: [number, number],
  extraTransferMin = 0
): RouteWalkLeg {
  const haversine = calculateDistanceMeters(
    fromCoords[0],
    fromCoords[1],
    toCoords[0],
    toCoords[1]
  );
  const walkMeters = Math.round(haversine * PEDESTRIAN_DETOUR_FACTOR);
  const walkMin = Math.max(1, Math.round(walkMeters / WALK_SPEED_M_PER_MIN + extraTransferMin));
  return {
    type: 'walk',
    fromLabel,
    toLabel,
    fromCoords,
    toCoords,
    distanceMeters: walkMeters,
    durationMin: walkMin,
  };
}

interface RaptorLabel {
  arrivalMin: number;
  walkMin: number;
  walkMeters: number;
  transfers: number;
  legs: RouteLeg[];
  usedLineIds: Set<string>;
}

function selectAccessStops(
  point: RoutePoint,
  stations: RailStation[]
): Array<{ station: RailStation; walkMeters: number; walkMin: number }> {
  const exact = point.stationId
    ? stations.find((s) => s.id === point.stationId) ?? null
    : null;

  const scored = stations
    .map((station) => {
      const straight = calculateDistanceMeters(point.lat, point.lon, station.lat, station.lon);
      const walkMeters = exact && station.id === exact.id ? 0 : Math.round(straight * PEDESTRIAN_DETOUR_FACTOR);
      return {
        station,
        straight,
        walkMeters,
        walkMin:
          exact && station.id === exact.id
            ? 0
            : Math.max(1, Math.round(walkMeters / WALK_SPEED_M_PER_MIN)),
      };
    })
    .sort((a, b) => a.straight - b.straight);

  if (exact) {
    const nearby = scored.filter((s) => s.station.id !== exact.id && s.straight <= MAX_TRANSFER_WALK_M).slice(0, 5);
    return [{ station: exact, walkMeters: 0, walkMin: 0 }, ...nearby];
  }

  const withinIdeal = scored.filter((s) => s.straight <= MAX_INITIAL_WALK_M).slice(0, 8);
  if (withinIdeal.length > 0) return withinIdeal;

  return scored.filter((s) => s.straight <= FALLBACK_MAX_WALK_M).slice(0, 5);
}

function insertCandidate(
  bucket: RaptorLabel[],
  candidate: RaptorLabel,
  maxPerStop = 3
): boolean {
  const existingSame = bucket.find(
    (b) => b.legs.map((l) => (l.type === 'transit' ? l.lineId : 'w')).join('>') ===
      candidate.legs.map((l) => (l.type === 'transit' ? l.lineId : 'w')).join('>')
  );
  if (existingSame) {
    if (candidate.arrivalMin < existingSame.arrivalMin) {
      Object.assign(existingSame, candidate);
      bucket.sort((a, b) => a.arrivalMin - b.arrivalMin);
      return true;
    }
    return false;
  }

  if (bucket.length < maxPerStop) {
    bucket.push(candidate);
    bucket.sort((a, b) => a.arrivalMin - b.arrivalMin);
    return true;
  }

  if (candidate.arrivalMin < bucket[bucket.length - 1].arrivalMin) {
    bucket[bucket.length - 1] = candidate;
    bucket.sort((a, b) => a.arrivalMin - b.arrivalMin);
    return true;
  }
  return false;
}

export function planMadridRoutes(
  dataset: RenfeStaticDataset,
  origin: RoutePoint,
  destination: RoutePoint,
  now = new Date()
): PlannedItinerary[] {
  const { patterns, madridStations } = buildDirectedPatterns(dataset, now);
  if (patterns.length === 0 || madridStations.length === 0) return [];

  const stationMap = new Map(madridStations.map((s) => [s.id, s]));

  // Precompute footpaths within 350 m Haversine
  const footpaths = new Map<string, Array<{ toStation: RailStation; walkMeters: number; walkMin: number }>>();
  for (const stA of madridStations) {
    const neighbors: Array<{ toStation: RailStation; walkMeters: number; walkMin: number }> = [];
    for (const stB of madridStations) {
      if (stA.id === stB.id) continue;
      const straight = calculateDistanceMeters(stA.lat, stA.lon, stB.lat, stB.lon);
      if (straight <= MAX_TRANSFER_WALK_M) {
        const walkMeters = Math.round(straight * PEDESTRIAN_DETOUR_FACTOR);
        neighbors.push({
          toStation: stB,
          walkMeters,
          walkMin: Math.max(1, Math.round(walkMeters / WALK_SPEED_M_PER_MIN + 1.5)),
        });
      }
    }
    footpaths.set(stA.id, neighbors);
  }

  // Patterns serving each station
  const patternsByStation = new Map<string, DirectedPattern[]>();
  for (const p of patterns) {
    for (const st of p.stations) {
      const list = patternsByStation.get(st.id) ?? [];
      list.push(p);
      patternsByStation.set(st.id, list);
    }
  }

  const originAccess = selectAccessStops(origin, madridStations);
  const destEgress = selectAccessStops(destination, madridStations);
  if (originAccess.length === 0 || destEgress.length === 0) return [];

  const destEgressMap = new Map(destEgress.map((e) => [e.station.id, e]));

  // Round-indexed best labels per stationId
  let currentLabels = new Map<string, RaptorLabel[]>();
  let markedStations = new Set<string>();

  for (const acc of originAccess) {
    const initialLegs: RouteLeg[] = [];
    if (acc.walkMeters > 20) {
      initialLegs.push(
        buildWalkLeg(origin.label, acc.station.name, [origin.lat, origin.lon], [
          acc.station.lat,
          acc.station.lon,
        ])
      );
    }
    const label: RaptorLabel = {
      arrivalMin: acc.walkMin,
      walkMin: acc.walkMin,
      walkMeters: acc.walkMeters,
      transfers: 0,
      legs: initialLegs,
      usedLineIds: new Set(),
    };
    currentLabels.set(acc.station.id, [label]);
    markedStations.add(acc.station.id);
  }

  const completedItineraries: PlannedItinerary[] = [];

  for (let round = 0; round <= MAX_TRANSFERS; round++) {
    const nextLabels = new Map<string, RaptorLabel[]>();
    const newlyMarked = new Set<string>();

    // Collect candidate patterns touching marked stations
    const activePatterns = new Set<DirectedPattern>();
    for (const sid of markedStations) {
      for (const pat of patternsByStation.get(sid) ?? []) {
        activePatterns.add(pat);
      }
    }

    for (const pattern of activePatterns) {
      const N = pattern.stations.length;
      const waitMin = MODE_WAIT_MINUTES[pattern.service];

      // Gather all boarding labels on this pattern
      const boardCandidates: Array<{ boardIdx: number; label: RaptorLabel }> = [];
      for (let i = 0; i < N; i++) {
        const st = pattern.stations[i];
        const stLabels = currentLabels.get(st.id);
        if (!stLabels) continue;
        for (const lbl of stLabels) {
          if (!lbl.usedLineIds.has(pattern.lineId)) {
            boardCandidates.push({ boardIdx: i, label: lbl });
          }
        }
      }

      if (boardCandidates.length === 0) continue;

      for (const { boardIdx, label } of boardCandidates) {
        const maxSteps = pattern.isCircular ? N - 1 : N - 1 - boardIdx;
        for (let step = 1; step <= maxSteps; step++) {
          const alightIdx = pattern.isCircular ? (boardIdx + step) % N : boardIdx + step;
          const boardSt = pattern.stations[boardIdx];
          const alightSt = pattern.stations[alightIdx];
          if (boardSt.id === alightSt.id) continue;

          const { pathCoords, intermediateStops, stopCount } = extractSegmentCoords(
            pattern,
            boardIdx,
            alightIdx
          );
          const distMeters = Math.round(calculatePolylineDistanceMeters(pathCoords));
          const rideMin = Math.max(
            1.5,
            distMeters / ((pattern.avgSpeedKmh * 1000) / 60) + intermediateStops.length * 0.55
          );
          const legTotalMin = Math.round(waitMin + rideMin);
          const nextArrival = label.arrivalMin + legTotalMin;

          const nextStopLabel = pattern.stations[(boardIdx + 1) % N]?.name ?? pattern.headsign;
          const directionLabel = pattern.isCircular
            ? `Circular · hacia ${nextStopLabel}`
            : `Sentido ${pattern.headsign}`;

          const transitLeg: RouteTransitLeg = {
            type: 'transit',
            lineId: pattern.lineId,
            lineCode: pattern.lineCode,
            lineName: pattern.lineName,
            service: pattern.service,
            direction: pattern.direction,
            directionLabel,
            isCircular: pattern.isCircular,
            boardStationId: boardSt.id,
            boardStationName: boardSt.name,
            alightStationId: alightSt.id,
            alightStationName: alightSt.name,
            intermediateStops,
            stopCount,
            distanceMeters: distMeters,
            waitMin: Math.round(waitMin),
            rideMin: Math.max(1, Math.round(rideMin)),
            durationMin: legTotalMin,
            pathCoords,
          };

          const transitLegsCount =
            label.legs.filter((l) => l.type === 'transit').length + 1;
          const nextUsed = new Set(label.usedLineIds);
          nextUsed.add(pattern.lineId);

          const candidate: RaptorLabel = {
            arrivalMin: nextArrival,
            walkMin: label.walkMin,
            walkMeters: label.walkMeters,
            transfers: transitLegsCount - 1,
            legs: [...label.legs, transitLeg],
            usedLineIds: nextUsed,
          };

          // Record completed itinerary if alight station reaches destination
          const egress = destEgressMap.get(alightSt.id);
          if (egress) {
            const finalLegs = [...candidate.legs];
            if (egress.walkMeters > 20) {
              finalLegs.push(
                buildWalkLeg(
                  alightSt.name,
                  destination.label,
                  [alightSt.lat, alightSt.lon],
                  [destination.lat, destination.lon]
                )
              );
            }
            const totalMin = Math.max(1, candidate.arrivalMin + egress.walkMin);
            const walkMin = candidate.walkMin + egress.walkMin;
            const walkMeters = candidate.walkMeters + egress.walkMeters;

            completedItineraries.push({
              id: finalLegs
                .map((l) =>
                  l.type === 'transit'
                    ? `${l.lineId}:${l.boardStationId}->${l.alightStationId}`
                    : `w`
                )
                .join('|'),
              badge: candidate.transfers === 0 ? 'Directa' : 'Combinada',
              totalMin,
              walkMin,
              walkMeters,
              transfers: candidate.transfers,
              legs: finalLegs,
            });
          }

          // Store for potential transfer
          const bucket = nextLabels.get(alightSt.id) ?? [];
          if (insertCandidate(bucket, candidate, 3)) {
            nextLabels.set(alightSt.id, bucket);
            newlyMarked.add(alightSt.id);
          }
        }
      }
    }

    if (newlyMarked.size === 0 || round === MAX_TRANSFERS) break;

    // Expand transfers: same station (internal buffer) + footpaths <= 350 m
    const transferredLabels = new Map<string, RaptorLabel[]>();
    const transferMarked = new Set<string>();

    for (const sid of newlyMarked) {
      const baseList = nextLabels.get(sid) ?? [];
      for (const lbl of baseList) {
        // Same-station transfer (2 min platform change)
        const sameStationBucket = transferredLabels.get(sid) ?? [];
        const internalTransferLabel: RaptorLabel = {
          ...lbl,
          arrivalMin: lbl.arrivalMin + 2,
        };
        if (insertCandidate(sameStationBucket, internalTransferLabel, 3)) {
          transferredLabels.set(sid, sameStationBucket);
          transferMarked.add(sid);
        }

        // Nearby station transfer <= 350 m
        const stFrom = stationMap.get(sid);
        if (!stFrom) continue;
        for (const fp of footpaths.get(sid) ?? []) {
          const walkLeg = buildWalkLeg(
            stFrom.name,
            fp.toStation.name,
            [stFrom.lat, stFrom.lon],
            [fp.toStation.lat, fp.toStation.lon],
            1.5
          );
          const fpLabel: RaptorLabel = {
            arrivalMin: lbl.arrivalMin + fp.walkMin,
            walkMin: lbl.walkMin + fp.walkMin,
            walkMeters: lbl.walkMeters + fp.walkMeters,
            transfers: lbl.transfers,
            legs: [...lbl.legs, walkLeg],
            usedLineIds: lbl.usedLineIds,
          };
          const targetBucket = transferredLabels.get(fp.toStation.id) ?? [];
          if (insertCandidate(targetBucket, fpLabel, 3)) {
            transferredLabels.set(fp.toStation.id, targetBucket);
            transferMarked.add(fp.toStation.id);
          }
        }
      }
    }

    currentLabels = transferredLabels;
    markedStations = transferMarked;
  }

  // Deduplicate by sequence of transit lines and choose up to 3 distinct alternatives
  const bestBySignature = new Map<string, PlannedItinerary>();
  for (const itin of completedItineraries) {
    const lineSig = itin.legs
      .filter((l): l is RouteTransitLeg => l.type === 'transit')
      .map((l) => l.lineId)
      .join('>');
    if (!lineSig) continue;

    const existing = bestBySignature.get(lineSig);
    if (
      !existing ||
      itin.totalMin < existing.totalMin ||
      (itin.totalMin === existing.totalMin && itin.walkMeters < existing.walkMeters)
    ) {
      bestBySignature.set(lineSig, itin);
    }
  }

  const allSorted = Array.from(bestBySignature.values()).sort((a, b) => {
    if (a.totalMin !== b.totalMin) return a.totalMin - b.totalMin;
    if (a.transfers !== b.transfers) return a.transfers - b.transfers;
    return a.walkMeters - b.walkMeters;
  });

  if (allSorted.length === 0) return [];

  const picked: PlannedItinerary[] = [];
  const usedIds = new Set<string>();

  // 1. Fastest overall
  const fastest = { ...allSorted[0], badge: 'Más rápida' as const };
  picked.push(fastest);
  usedIds.add(fastest.id);

  // 2. Best direct (0 transfers) if different
  const direct = allSorted.find((it) => it.transfers === 0 && !usedIds.has(it.id));
  if (direct) {
    picked.push({ ...direct, badge: 'Directa' });
    usedIds.add(direct.id);
  }

  // 3. Combined / alternative corridor with different primary line
  const fastestFirstLine = fastest.legs.find((l) => l.type === 'transit');
  const altDiffLine = allSorted.find((it) => {
    if (usedIds.has(it.id)) return false;
    const firstL = it.legs.find((l) => l.type === 'transit');
    return firstL && fastestFirstLine && firstL.type === 'transit' && fastestFirstLine.type === 'transit'
      ? firstL.lineId !== fastestFirstLine.lineId
      : true;
  });
  if (altDiffLine && picked.length < 3) {
    picked.push({
      ...altDiffLine,
      badge: altDiffLine.transfers > 0 ? 'Combinada' : 'Alternativa',
    });
    usedIds.add(altDiffLine.id);
  }

  // Fill remaining up to 3 if still < 3
  for (const it of allSorted) {
    if (picked.length >= 3) break;
    if (!usedIds.has(it.id)) {
      picked.push({
        ...it,
        badge: it.transfers === 0 ? 'Directa' : 'Alternativa',
      });
      usedIds.add(it.id);
    }
  }

  return picked;
}

export function formatItinerarySummaryText(
  itinerary: PlannedItinerary,
  origin: RoutePoint,
  destination: RoutePoint
): string {
  const header = `Ruta Madrid · Trenes by XivIoT (${itinerary.badge})\n${origin.label} → ${destination.label}\nDuración aprox.: ${itinerary.totalMin} min · ${
    itinerary.transfers === 0
      ? 'Directo'
      : `${itinerary.transfers} ${itinerary.transfers === 1 ? 'transbordo' : 'transbordos'}`
  } · ${itinerary.walkMin} min a pie\n`;

  const steps = itinerary.legs.map((leg, idx) => {
    if (leg.type === 'walk') {
      return `${idx + 1}. A pie (${leg.durationMin} min · ${leg.distanceMeters} m): ${leg.fromLabel} → ${leg.toLabel}`;
    }
    return `${idx + 1}. ${leg.lineCode} (${leg.directionLabel}) · ${leg.durationMin} min: Sube en ${leg.boardStationName} → Baja en ${leg.alightStationName} (${leg.stopCount} paradas)`;
  });

  return `${header}\n${steps.join('\n')}\n\nhttps://xiviot.com/trenes`;
}
