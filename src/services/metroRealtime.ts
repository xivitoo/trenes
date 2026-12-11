import type { MetroLiveStationResult, MetroLiveTrain } from '../types/rail';

const REQUEST_TIMEOUT_MS = 4500;
let cachedWebIdsMap: Record<string, string> | null = null;

function getMetroProxyBaseUrl(): string {
  const metroUrl = (import.meta.env.VITE_METRO_PROXY_URL as string | undefined) ?? '';
  const renfeUrl = (import.meta.env.VITE_RENFE_PROXY_URL as string | undefined) ?? '';
  const raw = metroUrl.trim() || renfeUrl.trim();
  return raw.replace(/\/+$/, '');
}

export async function loadMetroWebIds(): Promise<Record<string, string>> {
  if (cachedWebIdsMap) return cachedWebIdsMap;
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}data/metro-web-ids.json`);
    if (!res.ok) return {};
    cachedWebIdsMap = (await res.json()) as Record<string, string>;
    return cachedWebIdsMap;
  } catch {
    return {};
  }
}

function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export async function resolveMetroWebId(
  stationName: string,
  explicitWebId?: string
): Promise<string | null> {
  if (explicitWebId) return explicitWebId;
  const map = await loadMetroWebIds();
  if (map[stationName]) return map[stationName];
  const target = normalizeName(stationName);
  for (const [k, v] of Object.entries(map)) {
    if (normalizeName(k) === target) return v;
  }
  return null;
}

function decodeHtmlEntities(input: string): string {
  const named: Record<string, string> = {
    nbsp: ' ',
    amp: '&',
    quot: '"',
    apos: "'",
    lt: '<',
    gt: '>',
    ordm: 'º',
    ordf: 'ª',
    aacute: 'á',
    eacute: 'é',
    iacute: 'í',
    oacute: 'ó',
    uacute: 'ú',
    uuml: 'ü',
    ntilde: 'ñ',
    Aacute: 'Á',
    Eacute: 'É',
    Iacute: 'Í',
    Oacute: 'Ó',
    Uacute: 'Ú',
    Uuml: 'Ü',
    Ntilde: 'Ñ',
  };

  return input
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-zA-Z]+);/g, (full, key: string) => named[key] ?? full)
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseMetroDrupalHtml(
  html: string,
  webId: string,
  title?: string
): MetroLiveStationResult {
  const lastUpdateMatch = html.match(
    /class="next-trains-last-update"[^>]*>[\s\S]*?<\/span>\s*([0-9:]{5,8})/i
  );
  const lastUpdate = lastUpdateMatch?.[1]?.trim();

  const trains: MetroLiveTrain[] = [];
  const blocks = html.split('<div class="box__icon">');

  for (let i = 1; i < blocks.length; i++) {
    const block = blocks[i];

    const lineMatch = block.match(/linea-([a-z0-9]+)/i);
    const rawLine = lineMatch?.[1]?.toUpperCase() ?? '';
    const lineCode = rawLine === 'R' ? 'R' : rawLine ? `L${rawLine}` : 'L?';

    // Extract non-empty destination span
    const destMatches = Array.from(
      block.matchAll(/<span[^>]*class="[^"]*tiempo-espera__destino[^"]*"[^>]*>([\s\S]*?)<\/span>/gi)
    );
    let destination = '';
    for (const m of destMatches) {
      const text = decodeHtmlEntities(m[1].replace(/<[^>]+>/g, ''));
      if (text) {
        destination = text.replace(/^Dirección\s+/i, '').trim();
      }
    }
    if (!destination) continue;

    // Extract train arrival times (1º tren, 2º tren, etc.)
    const minMatches = Array.from(
      block.matchAll(/<span[^>]*class="[^"]*tiempo-espera__minutos[^"]*"[^>]*>([\s\S]*?)<\/span>/gi)
    );

    minMatches.forEach((m, idx) => {
      const clean = decodeHtmlEntities(m[1].replace(/<[^>]+>/g, ''));
      if (!clean) return;

      const orderMatch = clean.match(/(\d+)\s*[º°]/);
      const order = orderMatch ? Number(orderMatch[1]) : idx + 1;

      const afterColon = clean.includes(':') ? clean.split(':').slice(1).join(':').trim() : clean;
      let minutes: number | null = null;
      if (/en\s*(and[eé]n|estaci[oó]n)|<\s*1\s*min|inminente|llegando/i.test(afterColon)) {
        minutes = 0;
      } else {
        const minNum = afterColon.match(/(\d+)\s*min/i);
        if (minNum) {
          minutes = Number(minNum[1]);
        }
      }

      trains.push({
        lineCode,
        destination,
        minutes,
        rawText: afterColon,
        order,
      });
    });
  }

  trains.sort((a, b) => {
    const ma = a.minutes ?? 999;
    const mb = b.minutes ?? 999;
    if (ma !== mb) return ma - mb;
    return a.order - b.order;
  });

  return {
    webId,
    title,
    lastUpdate,
    fetchedAt: Date.now(),
    isLive: true,
    trains,
  };
}

interface WorkerMetroJson {
  webId?: string;
  title?: string;
  lastUpdate?: string;
  fetchedAt?: number;
  trains?: MetroLiveTrain[];
}

interface DrupalModalCommand {
  command?: string;
  data?: string;
  dialogOptions?: { title?: string };
}

export async function fetchMetroLiveDepartures(
  webId: string
): Promise<MetroLiveStationResult | null> {
  const proxyBase = getMetroProxyBaseUrl();
  if (!proxyBase) return null;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const url = `${proxyBase}/metro/${encodeURIComponent(webId)}`;
    const response = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;

    const payload = (await response.json()) as WorkerMetroJson | DrupalModalCommand[];

    // Case 1: Worker returned already-parsed structured JSON
    if (!Array.isArray(payload) && Array.isArray(payload.trains)) {
      return {
        webId: payload.webId ?? webId,
        title: payload.title,
        lastUpdate: payload.lastUpdate,
        fetchedAt: payload.fetchedAt ?? Date.now(),
        isLive: true,
        trains: payload.trains,
      };
    }

    // Case 2: Raw Drupal AJAX modal JSON array
    if (Array.isArray(payload)) {
      const dialog = payload.find((cmd) => typeof cmd.data === 'string');
      if (dialog?.data) {
        return parseMetroDrupalHtml(dialog.data, webId, dialog.dialogOptions?.title);
      }
    }

    return null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}
