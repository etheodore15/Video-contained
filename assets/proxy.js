// Browser-side page fetching. GitHub Pages is static, so pages are fetched
// through a public CORS proxy (a browser cannot read cross-origin HTML directly).
//
// Public proxies are individually unreliable, so each "proxy" the user can pick
// is really an ordered chain: the picked one is tried first, then the others as
// fallback. A request succeeds as soon as any adapter returns non-empty HTML.

// --- individual proxy adapters ---
const ADAPTERS = {
  'allorigins-get': {
    label: 'AllOrigins',
    build: (u) => `https://api.allorigins.win/get?url=${encodeURIComponent(u)}`,
    parse: async (res) => {
      const data = await res.json();
      return {
        html: (data && data.contents) || '',
        status: (data && data.status && data.status.http_code) || null,
      };
    },
  },
  'allorigins-raw': {
    label: 'AllOrigins (raw)',
    build: (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
    parse: async (res) => ({ html: await res.text(), status: res.ok ? res.status : null }),
  },
  corssh: {
    label: 'cors.sh',
    build: (u) => `https://proxy.cors.sh/${u}`,
    parse: async (res) => ({ html: await res.text(), status: res.status }),
  },
  corsproxy: {
    label: 'corsproxy.io',
    build: (u) => `https://corsproxy.io/?url=${encodeURIComponent(u)}`,
    parse: async (res) => ({ html: await res.text(), status: res.status }),
  },
};

// User-facing choices, each mapping to an ordered fallback chain.
export const PROXIES = {
  auto: { label: 'Auto (try all)', chain: ['allorigins-get', 'allorigins-raw', 'corssh', 'corsproxy'] },
  allorigins: { label: 'AllOrigins', chain: ['allorigins-get', 'allorigins-raw', 'corssh', 'corsproxy'] },
  corssh: { label: 'cors.sh', chain: ['corssh', 'allorigins-raw', 'allorigins-get', 'corsproxy'] },
  corsproxy: { label: 'corsproxy.io', chain: ['corsproxy', 'allorigins-raw', 'allorigins-get', 'corssh'] },
};

function looksLikeProxyError(html) {
  if (!html) return true;
  const head = html.slice(0, 200).toLowerCase();
  // Cloudflare "error code: 5xx" bodies and empty/JSON error blobs.
  return /error code:\s*5\d\d/.test(head) || head.startsWith('{"error"');
}

async function tryAdapter(adapterKey, url, timeoutMs) {
  const adapter = ADAPTERS[adapterKey];
  if (!adapter) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(adapter.build(url), {
      signal: controller.signal,
      headers: { Accept: 'text/html,application/json;q=0.9,*/*;q=0.8' },
    });
    const parsed = await adapter.parse(res);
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
 * @param {{ timeoutMs?: number }} [opts]
 */
export async function fetchViaProxy(url, proxyKey, opts = {}) {
  const timeoutMs = opts.timeoutMs || 15000;
  const chain = (PROXIES[proxyKey] || PROXIES.auto).chain;
  const started = performance.now();

  for (const adapterKey of chain) {
    const hit = await tryAdapter(adapterKey, url, timeoutMs);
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
