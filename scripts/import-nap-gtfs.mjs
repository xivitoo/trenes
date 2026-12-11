#!/usr/bin/env node
/**
 * Importador oficial de GTFS desde NAP (nap.transportes.gob.es)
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

const NAP_BASE = 'https://nap.transportes.gob.es/api';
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
    headers.forEach((h, idx) => {
      row[h] = cols[idx] ?? '';
    });
    return row;
  });
}

function normalizeName(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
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
  return clean || serviceType.toUpperCase();
}

function classifyRenfeLdMdService(route) {
  const text = `${route.route_short_name || ''} ${route.route_long_name || ''}`.toUpperCase();
  if (/(AVE|AVLO|ALVIA|EUROMED|INTERCITY|IC\b|LD\b|TALGO)/.test(text)) {
    return 'alta_velocidad';
  }
  return 'media_distancia';
}

function extractFicheroIdFromMeta(meta, datasetId) {
  if (!meta) return null;

  const pickBestFile = (arr) => {
    if (!Array.isArray(arr) || arr.length === 0) return null;
    const gtfsCandidates = arr.filter((f) => {
      const str = JSON.stringify(f).toLowerCase();
      return str.includes('gtfs') || str.includes('zip');
    });
    const list = gtfsCandidates.length > 0 ? gtfsCandidates : arr;
    const sorted = [...list].sort((a, b) => {
      const idA = Number(a.ficheroId ?? a.id ?? 0);
      const idB = Number(b.ficheroId ?? b.id ?? 0);
      return idB - idA;
    });
    const chosen = sorted[0];
    return chosen?.ficheroId ?? chosen?.id ?? null;
  };

  if (Array.isArray(meta)) {
    const matchingDataset = meta.find(
      (item) => Number(item.conjuntoDatoId ?? item.idConjuntoDato ?? item.id) === Number(datasetId)
    );
    if (matchingDataset) {
      if (Array.isArray(matchingDataset.ficheros)) {
        return pickBestFile(matchingDataset.ficheros);
      }
      return matchingDataset.ficheroId ?? matchingDataset.idFichero ?? null;
    }
    return pickBestFile(meta);
  }

  if (Array.isArray(meta.ficheros)) {
    return pickBestFile(meta.ficheros);
  }
  return meta.ficheroId ?? meta.idFichero ?? meta.id ?? null;
}

async function resolveNapFicheroId(datasetId, token) {
  const headers = { ApiKey: token, Accept: 'application/json' };

  try {
    const res = await fetch(`${NAP_BASE}/Fichero/${datasetId}`, { headers });
    if (res.ok) {
      const meta = await res.json();
      const fid = extractFicheroIdFromMeta(meta, datasetId);
      if (fid) return String(fid);
    }
  } catch {
    // Fallback to GetList
  }

  const listRes = await fetch(`${NAP_BASE}/Fichero/GetList`, { headers });
  if (!listRes.ok) {
    throw new Error(`No se pudo consultar NAP para conjunto ${datasetId} (HTTP ${listRes.status})`);
  }
  const listJson = await listRes.json();
  const fid = extractFicheroIdFromMeta(listJson, datasetId);
  if (!fid) {
    throw new Error(`No se encontró ficheroId GTFS para el conjunto NAP ${datasetId}`);
  }
  return String(fid);
}

async function downloadNapDatasetZip(datasetId, destZip, token) {
  const ficheroId = await resolveNapFicheroId(datasetId, token);
  console.log(`  Conjunto ${datasetId} -> ficheroId ${ficheroId}`);

  const candidateUrls = [
    `${NAP_BASE}/Fichero/downloadLink/${ficheroId}`,
    `${NAP_BASE}/Fichero/download/${ficheroId}`,
  ];

  for (const url of candidateUrls) {
    const res = await fetch(url, {
      headers: {
        ApiKey: token,
        Accept: 'application/octet-stream, application/zip, application/json, */*',
      },
      redirect: 'follow',
    });
    if (!res.ok) continue;

    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (ctype.includes('application/json') || ctype.includes('text/plain')) {
      const bodyText = (await res.text()).trim();
      let downloadUrl = bodyText.replace(/^"|"$/g, '');
      try {
        const parsed = JSON.parse(bodyText);
        downloadUrl = parsed.url || parsed.link || parsed.downloadLink || downloadUrl;
      } catch {
        // plain text URL
      }
      if (downloadUrl.startsWith('http')) {
        const fileRes = await fetch(downloadUrl);
        if (fileRes.ok) {
          fs.writeFileSync(destZip, Buffer.from(await fileRes.arrayBuffer()));
          return;
        }
      }
      continue;
    }

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 100 && buf[0] === 0x50 && buf[1] === 0x4b) {
      fs.writeFileSync(destZip, buf);
      return;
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
  tripTimesList,
}) {
  let firstDepartureMin = service === 'metro' || service === 'metro_ligero' ? 365 : 360;
  let lastDepartureMin = service === 'metro' || service === 'metro_ligero' ? 1525 : 1410;
  let headwayMin =
    service === 'metro' ? 5 : service === 'metro_ligero' ? 10 : service === 'cercanias' ? 20 : 90;

  if (tripTimesList.length >= 2) {
    const sortedStarts = tripTimesList
      .map((t) => t.startMin)
      .filter((m) => Number.isFinite(m))
      .sort((a, b) => a - b);
    if (sortedStarts.length >= 2) {
      firstDepartureMin = Math.max(0, sortedStarts[0]);
      lastDepartureMin = Math.min(1680, sortedStarts[sortedStarts.length - 1]);
      const diffs = [];
      for (let i = 1; i < sortedStarts.length; i++) {
        const d = sortedStarts[i] - sortedStarts[i - 1];
        if (d >= 2 && d <= 180) diffs.push(d);
      }
      if (diffs.length > 0) {
        diffs.sort((a, b) => a - b);
        headwayMin = Math.max(3, Math.round(diffs[Math.floor(diffs.length / 2)]));
      }
    }
  }

  const rep = tripTimesList.find((t) => t.offsets.length === stationSeq.length);
  const stopOffsets = stationSeq.map((stationId, idx) => ({
    stationId,
    offsetMin: rep ? rep.offsets[idx] : Math.round(idx * avgStopHopMin),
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

function processGtfsZip(zipPath, mode, webIdLookup) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `gtfs-${mode}-`));
  execSync(`unzip -oq "${zipPath}" -d "${tmpDir}"`);

  const stops = readCsv(path.join(tmpDir, 'stops.txt'));
  const routes = readCsv(path.join(tmpDir, 'routes.txt'));
  const trips = readCsv(path.join(tmpDir, 'trips.txt'));
  const stopTimes = readCsv(path.join(tmpDir, 'stop_times.txt'));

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

  for (const s of stops) {
    if (s.location_type === '1' || !s.parent_station) {
      const lat = Number(s.stop_lat);
      const lon = Number(s.stop_lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const sid = `${idPrefix}-${s.stop_id}`;
      const wid = mode === 'metro' ? webIdLookup.get(normalizeName(s.stop_name)) : undefined;
      const defaultService = mode === 'renfe_ld' ? 'media_distancia' : mode;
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
    }
  }
  for (const s of stops) {
    if (s.parent_station && stopToStationId.has(s.parent_station)) {
      stopToStationId.set(s.stop_id, stopToStationId.get(s.parent_station));
    }
  }

  const stopsByTrip = new Map();
  for (const st of stopTimes) {
    let arr = stopsByTrip.get(st.trip_id);
    if (!arr) {
      arr = [];
      stopsByTrip.set(st.trip_id, arr);
    }
    arr.push(st);
  }

  const stationById = new Map(stations.map((s) => [s.id, s]));
  const lines = [];
  const schedules = [];
  const seenLineKeys = new Set();

  for (const r of routes) {
    const serviceType = mode === 'renfe_ld' ? classifyRenfeLdMdService(r) : mode;
    const code = normalizeLineCode(r.route_short_name || r.route_id, serviceType);
    const routeTrips = trips.filter((t) => t.route_id === r.route_id);
    if (routeTrips.length === 0) continue;

    const dir0Trips = routeTrips.filter((t) => t.direction_id === '0' || !t.direction_id);
    const dir1Trips = routeTrips.filter((t) => t.direction_id === '1');

    const pickLongest = (list) => {
      let best = null;
      let bestLen = -1;
      for (const t of list) {
        const len = (stopsByTrip.get(t.trip_id) || []).length;
        if (len > bestLen) {
          bestLen = len;
          best = t;
        }
      }
      return best;
    };

    const idaMaster = pickLongest(dir0Trips.length ? dir0Trips : routeTrips);
    if (!idaMaster) continue;

    const extractSeq = (trip) => {
      const raw = [...(stopsByTrip.get(trip.trip_id) || [])].sort(
        (a, b) => Number(a.stop_sequence) - Number(b.stop_sequence)
      );
      const seq = raw.map((st) => stopToStationId.get(st.stop_id)).filter(Boolean);
      return seq.filter((id, idx) => idx === 0 || id !== seq[idx - 1]);
    };

    const uniqueIda = extractSeq(idaMaster);
    if (uniqueIda.length < 2) continue;

    const vueltaMaster = pickLongest(dir1Trips);
    const uniqueVuelta = vueltaMaster ? extractSeq(vueltaMaster) : [...uniqueIda].reverse();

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
      shapeIda: uniqueIda
        .map((id) => {
          const s = stationById.get(id);
          return s ? [s.lat, s.lon] : null;
        })
        .filter(Boolean),
      shapeVuelta: uniqueVuelta
        .map((id) => {
          const s = stationById.get(id);
          return s ? [s.lat, s.lon] : null;
        })
        .filter(Boolean),
      avgSpeedKmh,
    });

    const extractTripTiming = (tripList) =>
      tripList
        .slice(0, 120)
        .map((t) => {
          const rows = [...(stopsByTrip.get(t.trip_id) || [])].sort(
            (a, b) => Number(a.stop_sequence) - Number(b.stop_sequence)
          );
          if (rows.length === 0) return null;
          const startMin = parseGtfsTimeToMin(rows[0].departure_time || rows[0].arrival_time);
          if (startMin === null) return null;
          const offsets = [];
          let lastSid = null;
          for (const row of rows) {
            const sid = stopToStationId.get(row.stop_id);
            if (!sid || sid === lastSid) continue;
            lastSid = sid;
            const curMin = parseGtfsTimeToMin(row.departure_time || row.arrival_time);
            offsets.push(curMin !== null ? Math.max(0, curMin - startMin) : offsets.length * 2);
          }
          return { startMin, offsets };
        })
        .filter(Boolean);

    const avgHop = serviceType === 'metro' ? 2.1 : serviceType === 'metro_ligero' ? 2.3 : 4.5;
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
        tripTimesList: extractTripTiming(dir0Trips.length ? dir0Trips : routeTrips),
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
        tripTimesList: extractTripTiming(dir1Trips),
      })
    );
  }

  fs.rmSync(tmpDir, { recursive: true, force: true });
  return { stations, lines, schedules };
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
      const matched = webIdLookup.get(normalizeName(st.name));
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

  if (metroZip) {
    const metroData = processGtfsZip(metroZip, 'metro', webIdLookup);
    current.stations = [
      ...stripServicesFromStations(current.stations, ['metro']),
      ...metroData.stations,
    ];
    current.lines = [...current.lines.filter((l) => l.service !== 'metro'), ...metroData.lines];
    current.schedules = [
      ...current.schedules.filter((sc) => sc.service !== 'metro'),
      ...metroData.schedules,
    ];
    console.log(`Metro actualizado: ${metroData.stations.length} est., ${metroData.lines.length} líneas.`);
  }

  if (mlZip) {
    const mlData = processGtfsZip(mlZip, 'metro_ligero', webIdLookup);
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
    console.log(
      `Metro Ligero actualizado: ${mlData.stations.length} est., ${mlData.lines.length} líneas.`
    );
  }

  if (cercaniasZip) {
    const cercData = processGtfsZip(cercaniasZip, 'cercanias', webIdLookup);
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
    console.log(
      `Renfe Cercanías actualizado: ${cercData.stations.length} est., ${cercData.lines.length} líneas.`
    );
  }

  if (ldZip) {
    const ldData = processGtfsZip(ldZip, 'renfe_ld', webIdLookup);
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
    console.log(
      `Renfe MD/LD/AVE actualizado: ${ldData.stations.length} est., ${ldData.lines.length} líneas.`
    );
  }

  current.version = `2026.12.${Date.now()}`;
  current.generatedAt = new Date().toISOString();
  fs.writeFileSync(staticPath, JSON.stringify(current));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
