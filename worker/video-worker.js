// Video Contained — Cloudflare Worker
//
// Fetches a target URL server-side and scans its HTML for video signals using
// HTMLRewriter (a streaming parser), then returns just the counts as JSON.
//
// Why this is fast: it streams the origin response and scans as bytes arrive,
// sends a Range request so the origin only returns the top of the page, caps how
// much it reads, and returns a tiny JSON body — no full-page download to the
// browser, no public-proxy hop.
//
// Query params:
//   url    (required) the page to check
//   bytes  (optional) cap how much of the page to read. 0 = whole page.
//                     Defaults to 1,000,000. Clamped to [10 KB, 5 MB].
//
// Detection mirrors assets/detect.js in the main app. Keep the host list and
// extension list below in sync with that file.

const VIDEO_IFRAME_HOSTS = [
  'youtube.com', 'youtube-nocookie.com', 'youtu.be', 'player.vimeo.com', 'vimeo.com',
  'dailymotion.com', 'dai.ly', 'wistia.com', 'wistia.net', 'loom.com',
  'facebook.com/plugins/video', 'players.brightcove.net', 'brightcove.com',
  'jwplayer.com', 'streamable.com', 'twitch.tv', 'ted.com', 'video.wixstatic.com',
  'cdn.embedly.com',
];

const VIDEO_EXTENSIONS = [
  '.mp4', '.m4v', '.webm', '.ogv', '.mov', '.mkv', '.avi', '.flv', '.m3u8', '.mpd',
];

const DEFAULT_BYTES = 1_000_000;
const MIN_BYTES = 10_000;
const MAX_BYTES = 5_000_000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Max-Age': '86400',
};

function hostnameOf(value) {
  try {
    return new URL(value, 'https://placeholder.invalid').hostname.toLowerCase();
  } catch {
    return '';
  }
}

function looksLikeVideoUrl(value) {
  if (!value) return false;
  let path = String(value).toLowerCase();
  try {
    path = new URL(value, 'https://placeholder.invalid').pathname.toLowerCase();
  } catch {
    /* fall back to raw string */
  }
  return VIDEO_EXTENSIONS.some((ext) => path.endsWith(ext) || path.includes(`${ext}?`));
}

function isVideoIframe(src) {
  if (!src) return false;
  const host = hostnameOf(src);
  const full = String(src).toLowerCase();
  return VIDEO_IFRAME_HOSTS.some((h) => host.endsWith(h) || full.includes(h));
}

// Basic SSRF guard: refuse local/private/reserved literal hosts.
function isBlockedHost(hostname) {
  const host = (hostname || '').toLowerCase();
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    const p = host.split('.').map(Number);
    if (p.some((n) => n > 255)) return true;
    const [a, b] = p;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local + cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (host.includes(':')) {
    if (host === '::1' || host === '::') return true;
    if (host.startsWith('fe80') || host.startsWith('fc') || host.startsWith('fd')) return true;
  }
  return false;
}

function clampBytes(raw) {
  if (raw === null || raw === undefined || raw === '') return DEFAULT_BYTES;
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_BYTES;
  if (n <= 0) return 0; // whole page
  return Math.min(MAX_BYTES, Math.max(MIN_BYTES, Math.floor(n)));
}

function zeroBreakdown() {
  return { videoTag: 0, iframe: 0, openGraph: 0, jsonLd: 0, embedObject: 0, directLink: 0 };
}

function parseJsonLd(raw, record) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return;
  }
  const stack = Array.isArray(data) ? [...data] : [data];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    const type = node['@type'];
    const types = Array.isArray(type) ? type : [type];
    if (types.some((t) => typeof t === 'string' && t.toLowerCase() === 'videoobject')) {
      record('jsonLd', node.contentUrl || node.embedUrl || node.url || node.name || '');
    }
    for (const value of Object.values(node)) {
      if (value && typeof value === 'object') stack.push(value);
    }
  }
}

// Read/discard a stream, stopping after maxBytes (0 = no cap). Driving the
// stream is what makes HTMLRewriter run its handlers.
async function drive(stream, maxBytes) {
  const reader = stream.getReader();
  let received = 0;
  try {
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (maxBytes && received >= maxBytes) {
        await reader.cancel();
        break;
      }
    }
  } catch {
    /* ignore */
  }
  return received;
}

// Build an HTMLRewriter that tallies video signals as the document streams.
// Exported so it can be exercised with a real HTMLRewriter in tests.
export function createScan() {
  const breakdown = zeroBreakdown();
  const seen = new Set();
  const record = (kind, source) => {
    const s = (source || '').trim().toLowerCase();
    if (s && seen.has(`src::${s}`)) return;
    const key = `${kind}::${s}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (s) seen.add(`src::${s}`);
    breakdown[kind] += 1;
  };

  let ldBuffer = '';
  const rewriter = new HTMLRewriter()
    .on('video', {
      element(el) {
        record('videoTag', el.getAttribute('src') || el.getAttribute('data-src') || '');
      },
    })
    .on('iframe', {
      element(el) {
        const src = el.getAttribute('src') || el.getAttribute('data-src') || '';
        if (isVideoIframe(src)) record('iframe', src);
      },
    })
    .on('meta', {
      element(el) {
        const prop = (el.getAttribute('property') || el.getAttribute('name') || '').toLowerCase();
        const content = el.getAttribute('content') || '';
        if (
          content &&
          ['og:video', 'og:video:url', 'og:video:secure_url', 'twitter:player', 'twitter:player:stream'].includes(prop)
        ) {
          record('openGraph', content);
        }
      },
    })
    .on('embed', {
      element(el) {
        const src = el.getAttribute('src') || '';
        const type = (el.getAttribute('type') || '').toLowerCase();
        if (type.startsWith('video/') || looksLikeVideoUrl(src) || isVideoIframe(src)) record('embedObject', src);
      },
    })
    .on('object', {
      element(el) {
        const src = el.getAttribute('data') || el.getAttribute('src') || '';
        const type = (el.getAttribute('type') || '').toLowerCase();
        if (type.startsWith('video/') || looksLikeVideoUrl(src) || isVideoIframe(src)) record('embedObject', src);
      },
    })
    .on('a[href]', {
      element(el) {
        const href = el.getAttribute('href') || '';
        if (looksLikeVideoUrl(href)) record('directLink', href);
      },
    })
    .on('script[type="application/ld+json"]', {
      text(t) {
        ldBuffer += t.text;
        if (t.lastInTextNode) {
          parseJsonLd(ldBuffer, record);
          ldBuffer = '';
        }
      },
    });

  return {
    rewriter,
    result() {
      const videoCount = Object.values(breakdown).reduce((a, b) => a + b, 0);
      return { videoCount, hasVideo: videoCount > 0, breakdown };
    },
  };
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });

    const started = Date.now();
    const reqUrl = new URL(request.url);
    const target = reqUrl.searchParams.get('url');
    const maxBytes = clampBytes(reqUrl.searchParams.get('bytes'));

    const respond = (obj, status = 200) =>
      new Response(JSON.stringify(obj), {
        status,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS },
      });

    if (!target) return respond({ ok: false, error: 'Missing "url" query parameter.' }, 400);

    let parsed;
    try {
      parsed = new URL(target);
    } catch {
      return respond({ ok: false, url: target, error: 'Invalid URL.' }, 400);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return respond({ ok: false, url: target, error: 'Only http and https URLs are supported.' }, 400);
    }
    if (isBlockedHost(parsed.hostname)) {
      return respond({ ok: false, url: target, error: 'Refusing to fetch a private or local host.' }, 400);
    }

    let originResp;
    try {
      originResp = await fetch(parsed.toString(), {
        redirect: 'follow',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (compatible; VideoContainedWorker/1.0; +https://github.com/etheodore15/Video-contained)',
          Accept: 'text/html,application/xhtml+xml',
          ...(maxBytes ? { Range: `bytes=0-${maxBytes - 1}` } : {}),
        },
      });
    } catch (err) {
      return respond({
        ok: false, url: target, reachable: false, status: null,
        error: `Fetch failed: ${err && err.message ? err.message : err}`,
        elapsedMs: Date.now() - started,
      });
    }

    const contentType = originResp.headers.get('content-type') || '';
    const isHtml = !contentType || /html|xml/i.test(contentType);
    const reachable = originResp.status >= 200 && originResp.status < 400;

    if (!isHtml || !originResp.body) {
      return respond({
        ok: true, url: target, finalUrl: originResp.url, status: originResp.status, reachable,
        hasVideo: false, videoCount: 0, breakdown: zeroBreakdown(), contentType,
        note: isHtml ? 'No response body' : 'Non-HTML document',
        elapsedMs: Date.now() - started,
      });
    }

    const scan = createScan();
    const transformed = scan.rewriter.transform(originResp);
    const bytesScanned = await drive(transformed.body, maxBytes);

    const { videoCount, breakdown } = scan.result();
    return respond({
      ok: true,
      url: target,
      finalUrl: originResp.url,
      status: originResp.status,
      reachable,
      hasVideo: videoCount > 0,
      videoCount,
      breakdown,
      contentType,
      bytesScanned,
      capped: maxBytes ? bytesScanned >= maxBytes : false,
      elapsedMs: Date.now() - started,
    });
  },
};
