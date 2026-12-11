#!/usr/bin/env node
/**
 * Actualizador automático de IDs web de estaciones de Metro de Madrid
 * (extraídos del autocompletado oficial de metromadrid.es).
 *
 * Se ejecuta en GitHub Actions en el primer deploy y 1 vez al mes (día 1, 04:00 UTC),
 * o manualmente con: node scripts/update-metro-web-ids.mjs
 */

import fs from 'node:fs/promises';
import path from 'node:path';

const OUTPUT_FILE = path.resolve('public/data/metro-web-ids.json');
const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'es-ES,es;q=0.9',
};

const CONSULTAS = [
  'al', 'an', 'ar', 'as', 'at', 'av', 'ba', 'be', 'bi', 'bo', 'bu', 'ca', 'ce', 'ci', 'co', 'cu', 'ch',
  'da', 'de', 'di', 'do', 'du', 'el', 'en', 'er', 'es', 'fa', 'fe', 'fi', 'fo', 'fu', 'ga', 'ge', 'gi',
  'go', 'gu', 'ha', 'he', 'hi', 'ho', 'hu', 'ig', 'il', 'in', 'is', 'ja', 'je', 'ji', 'jo', 'ju', 'la',
  'le', 'li', 'lo', 'lu', 'll', 'ma', 'me', 'mi', 'mo', 'mu', 'na', 'ne', 'ni', 'no', 'nu', 'ol', 'op',
  'or', 'os', 'pa', 'pe', 'pi', 'po', 'pr', 'pu', 'qu', 'ra', 're', 'ri', 'ro', 'ru', 'sa', 'se', 'si',
  'so', 'su', 'ta', 'te', 'ti', 'to', 'tu', 'tr', 'ul', 'un', 'ur', 'us', 'va', 've', 'vi', 'vo', 'vu',
  'za', 'ze', 'zi', 'zo', 'zu',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  // 1. Obtener la portada para extraer el token activo y cookies de sesión
  const homeRes = await fetch('https://www.metromadrid.es/es', { headers: HEADERS });
  if (!homeRes.ok) {
    throw new Error(`No se pudo cargar metromadrid.es (HTTP ${homeRes.status})`);
  }

  const html = await homeRes.text();
  const cookies =
    homeRes.headers.getSetCookie?.().map((c) => c.split(';')[0]).join('; ') || '';

  // Busca la ruta del autocompletado incrustada en el input del buscador
  const tokenMatch = html.match(
    /\/es\/metro_search_station\/autocomplete_station\/([A-Za-z0-9_-]+)/
  );
  if (!tokenMatch) {
    throw new Error(
      'No se encontró el token de autocomplete_station en el HTML (posible bloqueo WAF).'
    );
  }

  const urlBase = `https://www.metromadrid.es${tokenMatch[0]}`;
  console.log('Token extraído correctamente.');

  // 2. Barrido de estaciones
  const estaciones = {};
  for (const q of CONSULTAS) {
    const res = await fetch(`${urlBase}?q=${encodeURIComponent(q)}`, {
      headers: {
        ...HEADERS,
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json, text/javascript, */*; q=0.01',
        Referer: 'https://www.metromadrid.es/es',
        ...(cookies ? { Cookie: cookies } : {}),
      },
    });

    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        for (const item of data) {
          const texto = String(item.label || item.name || item.value || '').trim();
          const valor = String(item.id || item.value || '');
          const matchId = valor.match(/\d+/);

          if (matchId && texto) {
            const nombreLimpio = texto.replace(/\s*\(\d+\)\s*$/, '').trim();
            estaciones[nombreLimpio] = matchId[0];
          }
        }
      }
    }
    await sleep(200);
  }

  // Ordenar alfabéticamente para que los diffs de git sean limpios
  const ordenadas = Object.fromEntries(
    Object.entries(estaciones).sort(([a], [b]) => a.localeCompare(b, 'es'))
  );

  const total = Object.keys(ordenadas).length;
  console.log(`Estaciones capturadas: ${total}`);

  // 3. Validación de seguridad para no sobrescribir con datos vacíos si hay bloqueo
  if (total < 240) {
    throw new Error(`Captura incompleta (${total} estaciones). Se conserva el JSON anterior.`);
  }

  await fs.mkdir(path.dirname(OUTPUT_FILE), { recursive: true });
  await fs.writeFile(OUTPUT_FILE, JSON.stringify(ordenadas, null, 2) + '\n', 'utf8');
  console.log(`Archivo ${path.relative(process.cwd(), OUTPUT_FILE)} actualizado.`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
