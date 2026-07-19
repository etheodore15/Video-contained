// Client for the optional Cloudflare Worker backend (worker/video-worker.js).
// When a Worker URL is configured, the app calls it instead of a public CORS
// proxy: the Worker scans the page server-side and returns the counts directly,
// so there's no client-side parsing and a tiny payload.

// Shape a Worker JSON response into the row fields the app expects. Pure so it
// can be unit-tested without a network.
export function normalizeWorkerResult(data) {
  const breakdown = data && data.breakdown ? data.breakdown : null;
  const videoCount = Number(data && data.videoCount) || 0;
  const ok = !!(data && data.ok);
  return {
    ok,
    reachable: !!(data && data.reachable),
    status: data && data.status != null ? data.status : null,
    hasVideo: !!(data && data.hasVideo) || videoCount > 0,
    videoCount,
    breakdown,
    error: data && data.error ? data.error : ok ? null : 'Worker error',
  };
}

/**
 * Fetch video counts for a URL via the Worker. Never throws.
 * @param {string} workerBase  e.g. https://video-contained-worker.you.workers.dev
 * @param {string} targetUrl
 * @param {number} bytes  byte cap; 0 = whole page
 * @param {{ timeoutMs?: number }} [opts]
 */
export async function fetchViaWorker(workerBase, targetUrl, bytes, opts = {}) {
  const timeoutMs = opts.timeoutMs || 20000;
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const u = new URL(workerBase);
    u.searchParams.set('url', targetUrl);
    u.searchParams.set('bytes', String(bytes > 0 && Number.isFinite(bytes) ? bytes : 0));
    const res = await fetch(u.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* non-JSON */
    }
    if (!data) {
      return {
        ok: false, reachable: false, status: null, hasVideo: false, videoCount: 0,
        breakdown: null, error: `Worker returned non-JSON (HTTP ${res.status})`,
        elapsedMs: performance.now() - started,
      };
    }
    const norm = normalizeWorkerResult(data);
    norm.elapsedMs = performance.now() - started;
    return norm;
  } catch (err) {
    const aborted = err && err.name === 'AbortError';
    return {
      ok: false, reachable: false, status: null, hasVideo: false, videoCount: 0, breakdown: null,
      error: aborted ? `Timed out after ${timeoutMs} ms` : err.message || 'Worker fetch failed',
      elapsedMs: performance.now() - started,
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Validate a Worker base URL. Returns the normalized string or null. */
export function validWorkerUrl(raw) {
  if (!raw || !raw.trim()) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.origin + u.pathname.replace(/\/$/, '');
  } catch {
    return null;
  }
}
