// Browser-side page fetching. GitHub Pages is static, so pages are fetched
// through a public CORS proxy (a browser cannot read cross-origin HTML directly).
//
// Public proxies are individually unreliable, so each "proxy" the user can pick
// is really an ordered chain: the picked one is tried first, then the others as
// fallback. A request succeeds as soon as any adapter returns non-empty HTML.
//
// Speed: we only need the page *source*, and video signals live near the top of
// the document, so raw proxies are streamed and the read is aborted once a byte
// cap is reached — big pages don't drag, small pages are unaffected.

const DEFAULT_MAX_BYTES = 1_000_000; // ~1 MB: covers virtually all real pages in full

// Read a streaming response, stopping (and aborting the request) once maxBytes
// have been received. Returns the decoded text collected so far.
export async function readCapped(res, maxBytes, controller) {
  if (!res.body || typeof res.body.getReader !== 'function') {
    const text = await res.text();
    return maxBytes && text.length > maxBytes ? text.slice(0, maxBytes) : text;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let html = '';
  let received = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.length;
    html += decoder.decode(value, { stream: true });
    if (maxBytes && received >= maxBytes) {
      try { await reader.cancel(); } catch { /* ignore */ }
      try { controller.abort(); } catch { /* ignore */ }
      break;
    }
  }
  html += decoder.decode();
  return html;
}

// --- individual proxy adapters ---
// raw:true adapters return the page body directly and can be streamed/capped.
// The JSON adapter wraps the body in JSON, so it can't be truncated mid-stream;
// its content is sliced to the cap after parsing to keep detection bounded.
const ADAPTERS = {
  'allorigins-get': {
    label: 'AllOrigins',
    raw: false,
    build: (u) => `https://api.allorigins.win/get?url=${encodeURIComponent(u)}`,
    parse: async (res, maxBytes) => {
      const data = await res.json();
      let html = (data && data.contents) || '';
      if (maxBytes && html.length > maxBytes) html = html.slice(0, maxBytes);
      return { html, status: (data && data.status && data.status.http_code) || null };
    },
  },
  'allorigins-raw': {
    label: 'AllOrigins (raw)',
    raw: true,
    build: (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
    parse: async (res, maxBytes, controller) => ({
      html: await readCapped(res, maxBytes, controller),
      status: res.ok ? res.status : null,
    }),
  },
  corssh: {
    label: 'cors.sh',
    raw: true,
    build: (u) => `https://proxy.cors.sh/${u}`,
    parse: async (res, maxBytes, controller) => ({
      html: await readCapped(res, maxBytes, controller),
      status: res.status,
    }),
  },
  corsproxy: {
    label: 'corsproxy.io',
    raw: true,
    build: (u) => `https://corsproxy.io/?url=${encodeURIComponent(u)}`,
    parse: async (res, maxBytes, controller) => ({
      html: await readCapped(res, maxBytes, controller),
      status: res.status,
    }),
  },
};

// User-facing choices, each mapping to an ordered fallback chain. Capped modes
// favour raw (streamable) adapters first so the byte cap actually saves transfer.
export const PROXIES = {
  auto: { label: 'Auto (try all)', chain: ['allorigins-raw', 'corssh', 'allorigins-get', 'corsproxy'] },
  allorigins: { label: 'AllOrigins', chain: ['allorigins-raw', 'allorigins-get', 'corssh', 'corsproxy'] },
  corssh: { label: 'cors.sh', chain: ['corssh', 'allorigins-raw', 'allorigins-get', 'corsproxy'] },
  corsproxy: { label: 'corsproxy.io', chain: ['corsproxy', 'allorigins-raw', 'allorigins-get', 'corssh'] },
};

function looksLikeProxyError(html) {
  if (!html) return true;
  const head = html.slice(0, 200).toLowerCase();
  // Cloudflare "error code: 5xx" bodies and empty/JSON error blobs.
  return /error code:\s*5\d\d/.test(head) || head.startsWith('{"error"');
}

async function tryAdapter(adapterKey, url, timeoutMs, maxBytes) {
  const adapter = ADAPTERS[adapterKey];
  if (!adapter) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(adapter.build(url), {
      signal: controller.signal,
      headers: { Accept: 'text/html,application/json;q=0.9,*/*;q=0.8' },
    });
    const parsed = await adapter.parse(res, maxBytes, controller);
    if (!parsed.html || looksLikeProxyError(parsed.html)) return null;
    return { html: parsed.html, status: parsed.status, via: adapter.label };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch a URL's HTML through the chosen proxy chain, falling back across
 * proxies until one returns usable HTML. Never throws.
 *
 * @param {string} url
 * @param {string} proxyKey  key into PROXIES
 * @param {{ timeoutMs?: number, maxBytes?: number }} [opts]
 *   maxBytes: stop reading each page after this many bytes (0 / Infinity = no cap).
 */
export async function fetchViaProxy(url, proxyKey, opts = {}) {
  const timeoutMs = opts.timeoutMs || 15000;
  const maxBytes = opts.maxBytes === undefined ? DEFAULT_MAX_BYTES : opts.maxBytes;
  const chain = (PROXIES[proxyKey] || PROXIES.auto).chain;
  const started = performance.now();

  for (const adapterKey of chain) {
    const hit = await tryAdapter(adapterKey, url, timeoutMs, maxBytes);
    if (hit) {
      const status = hit.status;
      const reachable = typeof status === 'number' ? status >= 200 && status < 400 : true;
      return {
        ok: true,
        reachable,
        status,
        html: hit.html,
        via: hit.via,
        error: reachable ? null : `HTTP ${status}`,
        elapsedMs: performance.now() - started,
      };
    }
  }

  return {
    ok: false,
    reachable: false,
    status: null,
    html: '',
    via: null,
    error: 'All proxies failed or timed out for this URL.',
    elapsedMs: performance.now() - started,
  };
}
