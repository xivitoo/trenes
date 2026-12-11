#!/usr/bin/env node
/**
 * Importador oficial de GTFS desde NAP (nap.transportes.gob.es) — API v2 + fallback v1
 *
 * Sincroniza los 4 conjuntos oficiales cuando NAP_API_KEY está configurado:
 *   - 933  : Metro de Madrid
 *   - 1226 : Metro Ligero de Madrid
 *   - 929  : Renfe Cercanías
 *   - 897  : Renfe Media Distancia, Larga Distancia y AVE
 *
 * Además actualiza los metroWebId en public/data/renfe-static.json desde public/data/metro-web-ids.json.
 *
 * Uso:
 *   NAP_API_KEY="tu_token_nap" node scripts/import-nap-gtfs.mjs
 *   node scripts/import-nap-gtfs.mjs --sync-web-ids
 */

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const NAP_ORIGIN = 'https://nap.transportes.gob.es';
const NAP_V2_BASE = `${NAP_ORIGIN}/api/v2`;
const NAP_V1_BASE = `${NAP_ORIGIN}/api`;

export const NAP_DATASET_IDS = {
  renfeLdMdAve: 897,
  renfeCercanias: 929,
  metroMadrid: 933,
  metroLigero: 1226,
};

const NUCLEO_CENTERS = [
  { name: 'Madrid', lat: 40.4168, lon: -3.7038, maxKm: 75 },
  { name: 'Barcelona', lat: 41.3874, lon: 2.1686, maxKm: 95 },
  { name: 'Valencia', lat: 39.4699, lon: -0.3763, maxKm: 75 },
  { name: 'Sevilla', lat: 37.3891, lon: -5.9845, maxKm: 65 },
  { name: 'Málaga', lat: 36.7213, lon: -4.4214, maxKm: 55 },
  { name: 'Cádiz', lat: 36.5297, lon: -6.2927, maxKm: 55 },
  { name: 'Asturias', lat: 43.3619, lon: -5.8494, maxKm: 65 },
  { name: 'Bilbao', lat: 43.263, lon: -2.935, maxKm: 50 },
  { name: 'San Sebastián', lat: 43.3183, lon: -1.9812, maxKm: 55 },
  { name: 'Santander', lat: 43.4623, lon: -3.8099, maxKm: 55 },
  { name: 'Murcia/Alicante', lat: 38.15, lon: -0.9, maxKm: 75 },
  { name: 'Zaragoza', lat: 41.6488, lon: -0.8891, maxKm: 55 },
];

function approxKm(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * 111.32;
  const dLon = (lon2 - lon1) * 111.32 * Math.cos((lat1 * Math.PI) / 180);
  return Math.hypot(dLat, dLon);
}

function inferNucleo(lat, lon) {
  let best = 'Corredor';
  let bestDist = Infinity;
  for (const c of NUCLEO_CENTERS) {
    const km = approxKm(lat, lon, c.lat, c.lon);
    if (km <= c.maxKm && km < bestDist) {
      bestDist = km;
      best = c.name;
    }
  }
  return best;
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function readCsv(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  const lines = raw.split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]);
  return lines.slice(1).map((line) => {
    const cols = parseCsvLine(line);
    const row = {};
    for (let idx = 0; idx < headers.length; idx++) {
      row[headers[idx]] = cols[idx] ?? '';
    }
    return row;
  });
}

async function streamCsv(filePath, onRow) {
  if (!fs.existsSync(filePath)) return;
  const stream = fs.createReadStream(filePath, { encoding: 'utf8' });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  let headers = null;
  let headerIdxMap = null;

  try {
    for await (const rawLine of rl) {
      if (!rawLine) continue;
      const line = headers === null ? rawLine.replace(/^\uFEFF/, '') : rawLine;
      if (!line.trim()) continue;
      if (headers === null) {
        headers = parseCsvLine(line);
        headerIdxMap = {};
        headers.forEach((h, i) => {
          headerIdxMap[h] = i;
        });
        continue;
      }
      const cols = parseCsvLine(line);
      await onRow(cols, headerIdxMap);
    }
  } finally {
    rl.close();
    stream.destroy();
  }
}

function findGtfsRootDir(dir, depth = 0) {
  if (fs.existsSync(path.join(dir, 'stops.txt')) && fs.existsSync(path.join(dir, 'routes.txt'))) {
    return dir;
  }
  if (depth >= 2) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      const found = findGtfsRootDir(path.join(dir, entry.name), depth + 1);
      if (found) return found;
    }
  }
  return null;
}

function normalizeName(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function lookupMetroWebId(name, webIdLookup) {
  const norm = normalizeName(name);
  if (!norm) return undefined;
  const direct = webIdLookup.get(norm);
  if (direct) return direct;
  const stripped = norm.replace(/^(estaciondemetro|estacionde|metro)/, '');
  if (stripped && webIdLookup.has(stripped)) return webIdLookup.get(stripped);
  return undefined;
}

function parseGtfsTimeToMin(hhmmss) {
  if (!hhmmss) return null;
  const parts = String(hhmmss).trim().split(':');
  if (parts.length < 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

function normalizeLineCode(shortName, serviceType) {
  const clean = String(shortName || '').trim().toUpperCase();
  if (serviceType === 'metro') {
    if (clean === 'R' || clean === 'RAMAL') return 'R';
    if (/^\d+[A-Z]?$/.test(clean)) return `L${clean}`;
    if (/^L\d+[A-Z]?$/.test(clean)) return clean;
    return clean || 'L?';
  }
  if (serviceType === 'metro_ligero') {
    if (/^ML\d+/.test(clean)) return clean;
    if (/^\d+$/.test(clean)) return `ML${clean}`;
    return clean || 'ML?';
  }
  if (serviceType === 'cercanias') {
    const cMatch = clean.match(/^C-?(\d+[A-Z]?)$/);
    if (cMatch) return `C-${cMatch[1]}`;
    return clean || 'CERC';
  }
  return clean || serviceType.toUpperCase();
}

function classifyRenfeLdMdService(route) {
  const text = `${route.route_short_name || ''} ${route.route_long_name || ''}`.toUpperCase();
  if (/(AVE|AVLO|ALVIA|EUROMED|INTERCITY|IC\b|LD\b|TALGO)/.test(text)) {
    return 'alta_velocidad';
  }
  return 'media_distancia';
}

function unwrapNapEnvelope(json) {
  if (json && typeof json === 'object' && !Array.isArray(json) && 'data' in json && json.data != null) {
    return json.data;
  }
  return json;
}

function pickBestGtfsFile(arr) {
  if (!Array.isArray(arr) || arr.length === 0) return null;

  const isGtfs = (f) => {
    const tipo = String(f.nombreTipoFichero ?? f.tipoFichero ?? '').toLowerCase();
    if (tipo.includes('gtfs')) return true;
    const str = JSON.stringify(f).toLowerCase();
    return str.includes('gtfs') || str.includes('.zip');
  };

  const validGtfs = arr.filter((f) => isGtfs(f) && f.esValido !== false);
  const anyGtfs = arr.filter((f) => isGtfs(f));
  const validAny = arr.filter((f) => f.esValido !== false);

  const list =
    validGtfs.length > 0
      ? validGtfs
      : anyGtfs.length > 0
      ? anyGtfs
      : validAny.length > 0
      ? validAny
      : arr;

  const sorted = [...list].sort((a, b) => {
    const tsA = Date.parse(a.fechaActualizacion ?? a.fechaModificacion ?? '') || 0;
    const tsB = Date.parse(b.fechaActualizacion ?? b.fechaModificacion ?? '') || 0;
    if (tsB !== tsA) return tsB - tsA;
    const idA = Number(a.ficheroId ?? a.idFichero ?? a.id ?? 0);
    const idB = Number(b.ficheroId ?? b.idFichero ?? b.id ?? 0);
    return idB - idA;
  });

  const chosen = sorted[0];
  return chosen?.ficheroId ?? chosen?.idFichero ?? chosen?.id ?? null;
}

export function extractFicheroIdFromMeta(meta, datasetId) {
  if (!meta) return null;
  const payload = unwrapNapEnvelope(meta);
  if (!payload) return null;

  if (Array.isArray(payload)) {
    const matchingDataset = payload.find(
      (item) =>
        Number(item.conjuntoDatoId ?? item.idConjuntoDato ?? item.id) === Number(datasetId)
    );
    if (matchingDataset) {
      if (Array.isArray(matchingDataset.ficheros)) {
        return pickBestGtfsFile(matchingDataset.ficheros);
      }
      return matchingDataset.ficheroId ?? matchingDataset.idFichero ?? null;
    }
    return pickBestGtfsFile(payload);
  }

  if (Array.isArray(payload.ficheros)) {
    return pickBestGtfsFile(payload.ficheros);
  }

  if (Array.isArray(payload.items)) {
    return extractFicheroIdFromMeta(payload.items, datasetId);
  }

  return payload.ficheroId ?? payload.idFichero ?? null;
}

export async function resolveNapFicheroId(datasetId, token, fetchImpl = fetch) {
  const headers = { ApiKey: token, Accept: 'application/json' };
  const diagnostics = [];

  // 1. Endpoint oficial NAP API v2: GET /api/v2/conjunto-dato/{conjuntoDatoId}
  try {
    const res = await fetchImpl(`${NAP_V2_BASE}/conjunto-dato/${datasetId}`, { headers });
    if (res.ok) {
      const json = await res.json();
      const fid = extractFicheroIdFromMeta(json, datasetId);
      if (fid) return String(fid);
      const msg = json?.message ? ` (${json.message})` : '';
      diagnostics.push(`v2/conjunto-dato/${datasetId}: sin ficheros GTFS${msg}`);
    } else {
      let msg = '';
      try {
        const errJson = await res.json();
        msg = errJson?.message ? ` - ${errJson.message}` : '';
      } catch {
        // ignore non-json error body
      }
      diagnostics.push(`v2/conjunto-dato/${datasetId}: HTTP ${res.status}${msg}`);
    }
  } catch (err) {
    diagnostics.push(`v2/conjunto-dato/${datasetId}: ${err.message}`);
  }

  // 2. Fallback API v1: /api/Fichero/{datasetId} y /api/Fichero/GetList
  for (const url of [`${NAP_V1_BASE}/Fichero/${datasetId}`, `${NAP_V1_BASE}/Fichero/GetList`]) {
    try {
      const res = await fetchImpl(url, { headers });
      if (res.ok) {
        const json = await res.json();
        const fid = extractFicheroIdFromMeta(json, datasetId);
        if (fid) return String(fid);
        diagnostics.push(`${url}: sin coincidencia`);
      } else {
        diagnostics.push(`${url}: HTTP ${res.status}`);
      }
    } catch (err) {
      diagnostics.push(`${url}: ${err.message}`);
    }
  }

  throw new Error(
    `No se encontró ficheroId GTFS para el conjunto NAP ${datasetId} [${diagnostics.join(' | ')}]`
  );
}

function isZipBuffer(buf) {
  return buf.length > 100 && buf[0] === 0x50 && buf[1] === 0x4b;
}

async function fetchZipFromUrl(rawUrl, destZip, token, fetchImpl) {
  const resolvedUrl = new URL(rawUrl, NAP_ORIGIN).toString();
  const isNapHost = new URL(resolvedUrl).hostname.endsWith('nap.transportes.gob.es');

  const attempt = async (withApiKey) => {
    const res = await fetchImpl(resolvedUrl, {
      headers: {
        ...(withApiKey ? { ApiKey: token } : {}),
        Accept: 'application/octet-stream, application/zip, */*',
      },
      redirect: 'follow',
    });
    if (!res.ok) return { ok: false, status: res.status };
    const buf = Buffer.from(await res.arrayBuffer());
    if (isZipBuffer(buf)) {
      fs.writeFileSync(destZip, buf);
      return { ok: true };
    }
    return { ok: false, status: res.status };
  };

  const first = await attempt(isNapHost);
  if (first.ok) return true;
  if (!isNapHost && (first.status === 401 || first.status === 403)) {
    const retry = await attempt(true);
    if (retry.ok) return true;
  }
  return false;
}

export async function downloadNapDatasetZip(datasetId, destZip, token, fetchImpl = fetch) {
  const ficheroId = await resolveNapFicheroId(datasetId, token, fetchImpl);
  console.log(`  Conjunto ${datasetId} -> ficheroId ${ficheroId}`);

  const candidateEndpoints = [
    // Oficial NAP API v2: GET /api/v2/fichero/{ficheroId}/descarga -> data.enlaceDescarga
    `${NAP_V2_BASE}/fichero/${ficheroId}/descarga`,
    // Fallbacks API v1
    `${NAP_V1_BASE}/Fichero/downloadLink/${ficheroId}`,
    `${NAP_V1_BASE}/Fichero/download/${ficheroId}`,
  ];

  for (const endpoint of candidateEndpoints) {
    let res;
    try {
      res = await fetchImpl(endpoint, {
        headers: {
          ApiKey: token,
          Accept: 'application/json, application/octet-stream, application/zip, */*',
        },
        redirect: 'follow',
      });
    } catch {
      continue;
    }
    if (!res.ok) continue;

    const buf = Buffer.from(await res.arrayBuffer());
    if (isZipBuffer(buf)) {
      fs.writeFileSync(destZip, buf);
      return;
    }

    const bodyText = buf.toString('utf8').trim();
    if (!bodyText) continue;

    let downloadUrl = bodyText.replace(/^"|"$/g, '');
    try {
      const parsed = JSON.parse(bodyText);
      const payload = unwrapNapEnvelope(parsed);
      downloadUrl =
        payload?.enlaceDescarga ||
        payload?.url ||
        payload?.link ||
        payload?.downloadLink ||
        parsed?.enlaceDescarga ||
        parsed?.url ||
        parsed?.link ||
        parsed?.downloadLink ||
        downloadUrl;
    } catch {
      // Puede ser texto plano con URL
    }

    if (typeof downloadUrl === 'string' && (downloadUrl.startsWith('http') || downloadUrl.startsWith('/'))) {
      const saved = await fetchZipFromUrl(downloadUrl, destZip, token, fetchImpl);
      if (saved) return;
    }
  }

  throw new Error(
    `No se pudo descargar el ZIP GTFS para conjunto ${datasetId} (fichero ${ficheroId})`
  );
}

function buildScheduleTemplate({
  id,
  trainPrefix,
  lineId,
  service,
  direction,
  headsign,
  stationSeq,
  avgStopHopMin,
  tripStartsMin,
  repOffsets,
}) {
  let firstDepartureMin = service === 'metro' || service === 'metro_ligero' ? 365 : 360;
  let lastDepartureMin = service === 'metro' || service === 'metro_ligero' ? 1525 : 1410;
  let headwayMin =
    service === 'metro' ? 5 : service === 'metro_ligero' ? 10 : service === 'cercanias' ? 20 : 90;

  if (tripStartsMin.length >= 2) {
    const uniqueSortedStarts = [...new Set(tripStartsMin.filter((m) => Number.isFinite(m)))].sort(
      (a, b) => a - b
    );
    if (uniqueSortedStarts.length >= 2) {
      firstDepartureMin = Math.max(0, uniqueSortedStarts[0]);
      lastDepartureMin = Math.min(1680, uniqueSortedStarts[uniqueSortedStarts.length - 1]);
      const diffs = [];
      for (let i = 1; i < uniqueSortedStarts.length; i++) {
        const d = uniqueSortedStarts[i] - uniqueSortedStarts[i - 1];
        if (d >= 2 && d <= 240) diffs.push(d);
      }
      if (diffs.length > 0) {
        diffs.sort((a, b) => a - b);
        headwayMin = Math.max(3, Math.round(diffs[Math.floor(diffs.length / 2)]));
      }
    }
  }

  const hasValidRep = Array.isArray(repOffsets) && repOffsets.length === stationSeq.length;
  const stopOffsets = stationSeq.map((stationId, idx) => ({
    stationId,
    offsetMin: hasValidRep ? repOffsets[idx] : Math.round(idx * avgStopHopMin),
  }));

  return {
    id,
    trainPrefix,
    lineId,
    service,
    direction,
    headsign,
    firstDepartureMin,
    lastDepartureMin,
    headwayMin,
    stopOffsets,
  };
}

function downsampleShape(points, maxPoints = 120) {
  if (!Array.isArray(points) || points.length <= maxPoints) return points;
  const out = [points[0]];
  const step = (points.length - 1) / (maxPoints - 1);
  for (let i = 1; i < maxPoints - 1; i++) {
    out.push(points[Math.round(i * step)]);
  }
  out.push(points[points.length - 1]);
  return out;
}

export async function processGtfsZip(zipPath, mode, webIdLookup) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `gtfs-${mode}-`));
  try {
    execSync(`unzip -oq "${zipPath}" -d "${tmpDir}"`);
    const gtfsDir = findGtfsRootDir(tmpDir);
    if (!gtfsDir) {
      throw new Error(`El ZIP de ${mode} no contiene stops.txt y routes.txt`);
    }

    const stops = readCsv(path.join(gtfsDir, 'stops.txt'));
    const routes = readCsv(path.join(gtfsDir, 'routes.txt'));

    const isMadridFixed = mode === 'metro' || mode === 'metro_ligero';
    const idPrefix =
      mode === 'metro'
        ? 'MET'
        : mode === 'metro_ligero'
        ? 'ML'
        : mode === 'cercanias'
        ? 'REN-C'
        : 'REN-LD';

    const stations = [];
    const stopToStationId = new Map();
    const defaultService = mode === 'renfe_ld' ? 'media_distancia' : mode;

    const registerStopAsStation = (s) => {
      if (stopToStationId.has(s.stop_id)) return;
      const lat = Number(s.stop_lat);
      const lon = Number(s.stop_lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      const sid = `${idPrefix}-${s.stop_id}`;
      const wid = mode === 'metro' ? lookupMetroWebId(s.stop_name, webIdLookup) : undefined;
      const nucleo = isMadridFixed
        ? 'Madrid'
        : mode === 'renfe_ld'
        ? 'Corredor'
        : inferNucleo(lat, lon);

      stations.push({
        id: sid,
        code: wid ?? (s.stop_code || s.stop_id),
        name: s.stop_name,
        nucleo,
        lat,
        lon,
        services: [defaultService],
        ...(wid ? { metroWebId: wid } : {}),
      });
      stopToStationId.set(s.stop_id, sid);
    };

    for (const s of stops) {
      if (s.location_type === '1' || !s.parent_station) {
        registerStopAsStation(s);
      }
    }
    for (const s of stops) {
      if (s.parent_station && stopToStationId.has(s.parent_station)) {
        stopToStationId.set(s.stop_id, stopToStationId.get(s.parent_station));
      } else if (!stopToStationId.has(s.stop_id)) {
        registerStopAsStation(s);
      }
    }

    // Stream trips.txt manteniendo solo metadatos ligeros de rutas conocidas
    const routeIds = new Set(routes.map((r) => r.route_id));
    const tripMeta = new Map();
    const tripsByRoute = new Map();

    await streamCsv(path.join(gtfsDir, 'trips.txt'), (cols, idx) => {
      const routeId = cols[idx.route_id] ?? '';
      const tripId = cols[idx.trip_id] ?? '';
      if (!tripId || !routeIds.has(routeId)) return;
      const directionId = cols[idx.direction_id] ?? '';
      const shapeId = idx.shape_id !== undefined ? cols[idx.shape_id] ?? '' : '';
      const meta = { routeId, directionId, shapeId };
      tripMeta.set(tripId, meta);
      let arr = tripsByRoute.get(routeId);
      if (!arr) {
        arr = [];
        tripsByRoute.set(routeId, arr);
      }
      arr.push(tripId);
    });

    // Pass 1 streaming sobre stop_times.txt: contar paradas y primer minuto por trip
    const tripStats = new Map();
    const stopTimesPath = path.join(gtfsDir, 'stop_times.txt');

    await streamCsv(stopTimesPath, (cols, idx) => {
      const tripId = cols[idx.trip_id] ?? '';
      if (!tripMeta.has(tripId)) return;
      const stopId = cols[idx.stop_id] ?? '';
      if (!stopToStationId.has(stopId)) return;

      const seq = Number(cols[idx.stop_sequence] ?? 0);
      const depStr =
        (idx.departure_time !== undefined ? cols[idx.departure_time] : '') ||
        (idx.arrival_time !== undefined ? cols[idx.arrival_time] : '');
      const depMin = parseGtfsTimeToMin(depStr);

      let stat = tripStats.get(tripId);
      if (!stat) {
        stat = { count: 1, minSeq: seq, firstMin: depMin };
        tripStats.set(tripId, stat);
      } else {
        stat.count++;
        if (seq < stat.minSeq || (stat.firstMin === null && depMin !== null)) {
          if (seq < stat.minSeq) stat.minSeq = seq;
          if (depMin !== null) stat.firstMin = depMin;
        }
      }
    });

    // Elegir únicamente trips maestros (1 ida + 1 vuelta por ruta) para Pass 2
    const routeMasterPlan = [];
    const selectedTripIds = new Set();
    const selectedShapeIds = new Set();

    const pickLongestTripId = (tripIdList) => {
      let bestId = null;
      let bestCount = -1;
      for (const tid of tripIdList) {
        const st = tripStats.get(tid);
        const count = st?.count ?? 0;
        if (count > bestCount || (count === bestCount && st?.firstMin !== null)) {
          bestCount = count;
          bestId = tid;
        }
      }
      return bestCount >= 2 ? bestId : null;
    };

    for (const r of routes) {
      const routeTripIds = tripsByRoute.get(r.route_id);
      if (!routeTripIds || routeTripIds.length === 0) continue;

      const dir0 = [];
      const dir1 = [];
      for (const tid of routeTripIds) {
        const d = tripMeta.get(tid)?.directionId;
        if (d === '1') dir1.push(tid);
        else dir0.push(tid);
      }

      const idaTripList = dir0.length > 0 ? dir0 : routeTripIds;
      const idaMasterId = pickLongestTripId(idaTripList);
      if (!idaMasterId) continue;

      const vueltaMasterId = pickLongestTripId(dir1);

      selectedTripIds.add(idaMasterId);
      const idaShape = tripMeta.get(idaMasterId)?.shapeId;
      if (idaShape) selectedShapeIds.add(idaShape);

      if (vueltaMasterId) {
        selectedTripIds.add(vueltaMasterId);
        const vueltaShape = tripMeta.get(vueltaMasterId)?.shapeId;
        if (vueltaShape) selectedShapeIds.add(vueltaShape);
      }

      routeMasterPlan.push({
        route: r,
        idaTripList,
        dir1,
        idaMasterId,
        vueltaMasterId,
      });
    }

    // Pass 2 streaming sobre stop_times.txt: solo filas de trips maestros
    const masterRowsByTrip = new Map();
    await streamCsv(stopTimesPath, (cols, idx) => {
      const tripId = cols[idx.trip_id] ?? '';
      if (!selectedTripIds.has(tripId)) return;
      let arr = masterRowsByTrip.get(tripId);
      if (!arr) {
        arr = [];
        masterRowsByTrip.set(tripId, arr);
      }
      arr.push({
        stop_id: cols[idx.stop_id] ?? '',
        stop_sequence: Number(cols[idx.stop_sequence] ?? 0),
        departure_time: idx.departure_time !== undefined ? cols[idx.departure_time] : '',
        arrival_time: idx.arrival_time !== undefined ? cols[idx.arrival_time] : '',
      });
    });

    // Opcional: leer shapes.txt solo para shapes de los maestros
    const shapePointsById = new Map();
    const shapesPath = path.join(gtfsDir, 'shapes.txt');
    if (selectedShapeIds.size > 0 && fs.existsSync(shapesPath)) {
      await streamCsv(shapesPath, (cols, idx) => {
        const shapeId = cols[idx.shape_id] ?? '';
        if (!selectedShapeIds.has(shapeId)) return;
        const lat = Number(cols[idx.shape_pt_lat]);
        const lon = Number(cols[idx.shape_pt_lon]);
        const seq = Number(cols[idx.shape_pt_sequence] ?? 0);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
        let arr = shapePointsById.get(shapeId);
        if (!arr) {
          arr = [];
          shapePointsById.set(shapeId, arr);
        }
        arr.push({ seq, lat, lon });
      });
    }

    const stationById = new Map(stations.map((s) => [s.id, s]));
    const lines = [];
    const schedules = [];
    const seenLineKeys = new Set();

    const extractMasterSeqAndOffsets = (tripId, avgHop) => {
      const raw = [...(masterRowsByTrip.get(tripId) || [])].sort(
        (a, b) => a.stop_sequence - b.stop_sequence
      );
      if (raw.length === 0) return { seq: [], offsets: [] };
      const startMin = parseGtfsTimeToMin(raw[0].departure_time || raw[0].arrival_time);
      const seq = [];
      const offsets = [];
      let lastSid = null;
      for (const row of raw) {
        const sid = stopToStationId.get(row.stop_id);
        if (!sid || sid === lastSid) continue;
        lastSid = sid;
        seq.push(sid);
        const curMin = parseGtfsTimeToMin(row.departure_time || row.arrival_time);
        offsets.push(
          startMin !== null && curMin !== null
            ? Math.max(0, curMin - startMin)
            : Math.round(offsets.length * avgHop)
        );
      }
      return { seq, offsets };
    };

    const buildShapeCoords = (tripId, fallbackSeq) => {
      const shapeId = tripId ? tripMeta.get(tripId)?.shapeId : '';
      const rawPts = shapeId ? shapePointsById.get(shapeId) : null;
      if (rawPts && rawPts.length >= 2) {
        const sorted = [...rawPts].sort((a, b) => a.seq - b.seq);
        return downsampleShape(
          sorted.map((p) => [Number(p.lat.toFixed(5)), Number(p.lon.toFixed(5))]),
          120
        );
      }
      return fallbackSeq
        .map((id) => {
          const s = stationById.get(id);
          return s ? [s.lat, s.lon] : null;
        })
        .filter(Boolean);
    };

    for (const plan of routeMasterPlan) {
      const { route: r, idaTripList, dir1, idaMasterId, vueltaMasterId } = plan;
      const serviceType = mode === 'renfe_ld' ? classifyRenfeLdMdService(r) : mode;
      const code = normalizeLineCode(r.route_short_name || r.route_id, serviceType);
      const avgHop = serviceType === 'metro' ? 2.1 : serviceType === 'metro_ligero' ? 2.3 : 4.5;

      const idaExtracted = extractMasterSeqAndOffsets(idaMasterId, avgHop);
      if (idaExtracted.seq.length < 2) continue;

      const vueltaExtracted = vueltaMasterId
        ? extractMasterSeqAndOffsets(vueltaMasterId, avgHop)
        : { seq: [], offsets: [] };

      const uniqueIda = idaExtracted.seq;
      const uniqueVuelta =
        vueltaExtracted.seq.length >= 2 ? vueltaExtracted.seq : [...uniqueIda].reverse();
      const vueltaOffsets =
        vueltaExtracted.seq.length >= 2
          ? vueltaExtracted.offsets
          : uniqueVuelta.map((_, idx) => Math.round(idx * avgHop));

      const firstSt = stationById.get(uniqueIda[0]);
      const lastSt = stationById.get(uniqueIda[uniqueIda.length - 1]);
      const nucleo = isMadridFixed
        ? 'Madrid'
        : mode === 'renfe_ld'
        ? 'Corredor'
        : firstSt?.nucleo || 'Corredor';

      const dedupKey = isMadridFixed
        ? `${idPrefix}-${code}`
        : `${idPrefix}-${nucleo}-${code}-${uniqueIda[0]}-${uniqueIda[uniqueIda.length - 1]}`;
      if (seenLineKeys.has(dedupKey)) continue;
      seenLineKeys.add(dedupKey);

      for (const sid of [...uniqueIda, ...uniqueVuelta]) {
        const st = stationById.get(sid);
        if (st && !st.services.includes(serviceType)) {
          st.services.push(serviceType);
        }
      }

      const operatorName =
        mode === 'metro'
          ? 'Metro de Madrid'
          : mode === 'metro_ligero'
          ? 'Metro Ligero de Madrid'
          : serviceType === 'alta_velocidad'
          ? 'Renfe AVE / LD'
          : serviceType === 'media_distancia'
          ? 'Renfe Media Distancia'
          : 'Renfe Cercanías';

      const avgSpeedKmh =
        serviceType === 'metro'
          ? 35
          : serviceType === 'metro_ligero'
          ? 28
          : serviceType === 'alta_velocidad'
          ? 240
          : serviceType === 'media_distancia'
          ? 135
          : 60;

      lines.push({
        id: dedupKey,
        code,
        name: r.route_long_name || `${firstSt?.name ?? ''} – ${lastSt?.name ?? ''}`,
        service: serviceType,
        nucleo,
        operator: operatorName,
        directionIdaLabel: lastSt?.name ?? 'Ida',
        directionVueltaLabel: firstSt?.name ?? 'Vuelta',
        stationsIda: uniqueIda,
        stationsVuelta: uniqueVuelta,
        shapeIda: buildShapeCoords(idaMasterId, uniqueIda),
        shapeVuelta: buildShapeCoords(vueltaMasterId, uniqueVuelta),
        avgSpeedKmh,
      });

      const idaStarts = idaTripList
        .map((tid) => tripStats.get(tid)?.firstMin)
        .filter((m) => Number.isFinite(m));
      const vueltaStarts = dir1
        .map((tid) => tripStats.get(tid)?.firstMin)
        .filter((m) => Number.isFinite(m));

      schedules.push(
        buildScheduleTemplate({
          id: `${dedupKey}-IDA`,
          trainPrefix: code,
          lineId: dedupKey,
          service: serviceType,
          direction: 'ida',
          headsign: lastSt?.name ?? 'Destino',
          stationSeq: uniqueIda,
          avgStopHopMin: avgHop,
          tripStartsMin: idaStarts,
          repOffsets: idaExtracted.offsets,
        }),
        buildScheduleTemplate({
          id: `${dedupKey}-VUELTA`,
          trainPrefix: code,
          lineId: dedupKey,
          service: serviceType,
          direction: 'vuelta',
          headsign: firstSt?.name ?? 'Origen',
          stationSeq: uniqueVuelta,
          avgStopHopMin: avgHop,
          tripStartsMin: vueltaStarts,
          repOffsets: vueltaOffsets,
        })
      );
    }

    // Filtrar estaciones que quedaron sin líneas activas en el feed
    const usedStationIds = new Set();
    for (const line of lines) {
      for (const sid of line.stationsIda) usedStationIds.add(sid);
      for (const sid of line.stationsVuelta) usedStationIds.add(sid);
    }
    const activeStations =
      usedStationIds.size > 0 ? stations.filter((s) => usedStationIds.has(s.id)) : stations;

    return { stations: activeStations, lines, schedules };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function stripServicesFromStations(stations, servicesToRemove) {
  const removeSet = new Set(servicesToRemove);
  const kept = [];
  for (const st of stations) {
    const remaining = st.services.filter((srv) => !removeSet.has(srv));
    if (remaining.length > 0) {
      kept.push({ ...st, services: remaining });
    }
  }
  return kept;
}

function getArgValue(args, flag) {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : null;
}

async function tryDownload(datasetId, label, destZip, token) {
  try {
    console.log(`Descargando GTFS ${label} (NAP ${datasetId})...`);
    await downloadNapDatasetZip(datasetId, destZip, token);
    return destZip;
  } catch (err) {
    console.warn(`::warning::No se pudo actualizar ${label} (NAP ${datasetId}): ${err.message}`);
    return null;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const syncWebIdsOnly = args.includes('--sync-web-ids');
  const skipRenfe = args.includes('--no-renfe');

  let metroZip = getArgValue(args, '--metro');
  let mlZip = getArgValue(args, '--ml');
  let cercaniasZip = getArgValue(args, '--cercanias');
  let ldZip = getArgValue(args, '--ld');

  const staticPath = 'public/data/renfe-static.json';
  const current = JSON.parse(fs.readFileSync(staticPath, 'utf8'));
  const webIds = JSON.parse(fs.readFileSync('public/data/metro-web-ids.json', 'utf8'));
  const webIdLookup = new Map(Object.entries(webIds).map(([k, v]) => [normalizeName(k), v]));

  let updatedIdsCount = 0;
  for (const st of current.stations) {
    if (st.services.includes('metro')) {
      const matched = lookupMetroWebId(st.name, webIdLookup);
      if (matched && st.metroWebId !== matched) {
        st.metroWebId = matched;
        updatedIdsCount++;
      }
    }
  }

  if (syncWebIdsOnly) {
    current.version = `2026.12.${Date.now()}`;
    current.generatedAt = new Date().toISOString();
    fs.writeFileSync(staticPath, JSON.stringify(current));
    console.log(`metroWebId sincronizados en catálogo local (${updatedIdsCount} actualizados).`);
    return;
  }

  const token = process.env.NAP_API_KEY;
  if (!token && !metroZip && !mlZip && !cercaniasZip && !ldZip) {
    console.error('Uso: NAP_API_KEY="tu_token" node scripts/import-nap-gtfs.mjs');
    console.error('  o: node scripts/import-nap-gtfs.mjs --sync-web-ids');
    process.exit(1);
  }

  if (token) {
    if (!metroZip) {
      metroZip = await tryDownload(
        NAP_DATASET_IDS.metroMadrid,
        'Metro de Madrid',
        path.join(os.tmpdir(), 'nap-933-metro.zip'),
        token
      );
    }
    if (!mlZip) {
      mlZip = await tryDownload(
        NAP_DATASET_IDS.metroLigero,
        'Metro Ligero',
        path.join(os.tmpdir(), 'nap-1226-ml.zip'),
        token
      );
    }
    if (!skipRenfe && !cercaniasZip) {
      cercaniasZip = await tryDownload(
        NAP_DATASET_IDS.renfeCercanias,
        'Renfe Cercanías',
        path.join(os.tmpdir(), 'nap-929-cercanias.zip'),
        token
      );
    }
    if (!skipRenfe && !ldZip) {
      ldZip = await tryDownload(
        NAP_DATASET_IDS.renfeLdMdAve,
        'Renfe MD/LD/AVE',
        path.join(os.tmpdir(), 'nap-897-renfe-ld.zip'),
        token
      );
    }
  }

  let updatedAnyFeed = false;

  if (metroZip) {
    const metroData = await processGtfsZip(metroZip, 'metro', webIdLookup);
    if (metroData.lines.length > 0) {
      current.stations = [
        ...stripServicesFromStations(current.stations, ['metro']),
        ...metroData.stations,
      ];
      current.lines = [...current.lines.filter((l) => l.service !== 'metro'), ...metroData.lines];
      current.schedules = [
        ...current.schedules.filter((sc) => sc.service !== 'metro'),
        ...metroData.schedules,
      ];
      updatedAnyFeed = true;
      console.log(`Metro actualizado: ${metroData.stations.length} est., ${metroData.lines.length} líneas.`);
    }
  }

  if (mlZip) {
    const mlData = await processGtfsZip(mlZip, 'metro_ligero', webIdLookup);
    if (mlData.lines.length > 0) {
      current.stations = [
        ...stripServicesFromStations(current.stations, ['metro_ligero']),
        ...mlData.stations,
      ];
      current.lines = [
        ...current.lines.filter((l) => l.service !== 'metro_ligero'),
        ...mlData.lines,
      ];
      current.schedules = [
        ...current.schedules.filter((sc) => sc.service !== 'metro_ligero'),
        ...mlData.schedules,
      ];
      updatedAnyFeed = true;
      console.log(
        `Metro Ligero actualizado: ${mlData.stations.length} est., ${mlData.lines.length} líneas.`
      );
    }
  }

  if (cercaniasZip) {
    const cercData = await processGtfsZip(cercaniasZip, 'cercanias', webIdLookup);
    if (cercData.lines.length > 0) {
      current.stations = [
        ...stripServicesFromStations(current.stations, ['cercanias']),
        ...cercData.stations,
      ];
      current.lines = [
        ...current.lines.filter((l) => l.service !== 'cercanias'),
        ...cercData.lines,
      ];
      current.schedules = [
        ...current.schedules.filter((sc) => sc.service !== 'cercanias'),
        ...cercData.schedules,
      ];
      updatedAnyFeed = true;
      console.log(
        `Renfe Cercanías actualizado: ${cercData.stations.length} est., ${cercData.lines.length} líneas.`
      );
    }
  }

  if (ldZip) {
    const ldData = await processGtfsZip(ldZip, 'renfe_ld', webIdLookup);
    if (ldData.lines.length > 0) {
      current.stations = [
        ...stripServicesFromStations(current.stations, ['media_distancia', 'alta_velocidad']),
        ...ldData.stations,
      ];
      current.lines = [
        ...current.lines.filter(
          (l) => l.service !== 'media_distancia' && l.service !== 'alta_velocidad'
        ),
        ...ldData.lines,
      ];
      current.schedules = [
        ...current.schedules.filter(
          (sc) => sc.service !== 'media_distancia' && sc.service !== 'alta_velocidad'
        ),
        ...ldData.schedules,
      ];
      updatedAnyFeed = true;
      console.log(
        `Renfe MD/LD/AVE actualizado: ${ldData.stations.length} est., ${ldData.lines.length} líneas.`
      );
    }
  }

  if (updatedAnyFeed || updatedIdsCount > 0) {
    current.version = `2026.12.${Date.now()}`;
    current.generatedAt = new Date().toISOString();
    fs.writeFileSync(staticPath, JSON.stringify(current));
  }
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
