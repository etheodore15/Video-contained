// Video detection. Operates on a DOM Document so the same logic runs against
// the browser's native DOMParser and against linkedom's document in Node tests.

// Hosts whose iframe embeds are video players.
export const VIDEO_IFRAME_HOSTS = [
  'youtube.com',
  'youtube-nocookie.com',
  'youtu.be',
  'player.vimeo.com',
  'vimeo.com',
  'dailymotion.com',
  'dai.ly',
  'wistia.com',
  'wistia.net',
  'loom.com',
  'facebook.com/plugins/video',
  'players.brightcove.net',
  'brightcove.com',
  'jwplayer.com',
  'streamable.com',
  'twitch.tv',
  'ted.com',
  'video.wixstatic.com',
  'cdn.embedly.com',
];

// File extensions that indicate a direct video resource.
export const VIDEO_EXTENSIONS = [
  '.mp4', '.m4v', '.webm', '.ogv', '.mov', '.mkv', '.avi', '.flv', '.m3u8', '.mpd',
];

function hostnameOf(value) {
  try {
    return new URL(value, 'https://placeholder.invalid').hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function looksLikeVideoUrl(value) {
  if (!value) return false;
  let path = String(value).toLowerCase();
  try {
    path = new URL(value, 'https://placeholder.invalid').pathname.toLowerCase();
  } catch {
    /* fall back to raw string matching */
  }
  return VIDEO_EXTENSIONS.some((ext) => path.endsWith(ext) || path.includes(`${ext}?`));
}

export function isVideoIframe(src) {
  if (!src) return false;
  const host = hostnameOf(src);
  const full = String(src).toLowerCase();
  return VIDEO_IFRAME_HOSTS.some((h) => host.endsWith(h) || full.includes(h));
}

/**
 * Count the videos embedded in a parsed HTML document.
 *
 * Counts, de-duplicated by source: <video> elements, video-host <iframe>
 * embeds, Open Graph / Twitter player video meta tags, JSON-LD VideoObject,
 * <embed>/<object> video, and direct links to video files.
 *
 * @param {Document} doc
 * @returns {{ count: number, hasVideo: boolean, breakdown: object, details: Array }}
 */
export function detectVideosFromDocument(doc) {
  const breakdown = {
    videoTag: 0, iframe: 0, openGraph: 0, jsonLd: 0, embedObject: 0, directLink: 0,
  };
  const details = [];
  const seen = new Set();

  if (!doc || typeof doc.querySelectorAll !== 'function') {
    return { count: 0, hasVideo: false, breakdown, details };
  }

  const record = (kind, source) => {
    const src = (source || '').trim().toLowerCase();
    if (src && seen.has(`src::${src}`)) return; // same source found another way
    const key = `${kind}::${src}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (src) seen.add(`src::${src}`);
    breakdown[kind] += 1;
    details.push({ kind, source: source || null });
  };

  // 1. <video> elements
  doc.querySelectorAll('video').forEach((el) => {
    const source = el.getAttribute('src')
      || (el.querySelector('source') && el.querySelector('source').getAttribute('src'))
      || el.getAttribute('data-src')
      || '';
    record('videoTag', source);
  });

  // 2. video-host <iframe> embeds
  doc.querySelectorAll('iframe').forEach((el) => {
    const src = el.getAttribute('src') || el.getAttribute('data-src') || '';
    if (isVideoIframe(src)) record('iframe', src);
  });

  // 3. Open Graph & Twitter player video meta tags
  doc.querySelectorAll('meta').forEach((el) => {
    const prop = (el.getAttribute('property') || el.getAttribute('name') || '').toLowerCase();
    const content = el.getAttribute('content') || '';
    if (!content) return;
    if (['og:video', 'og:video:url', 'og:video:secure_url', 'twitter:player', 'twitter:player:stream'].includes(prop)) {
      record('openGraph', content);
    }
  });

  // 4. JSON-LD VideoObject
  doc.querySelectorAll('script[type="application/ld+json"]').forEach((el) => {
    const raw = el.textContent;
    if (!raw || !raw.trim()) return;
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
  });

  // 5. <embed> / <object> pointing at a video
  doc.querySelectorAll('embed, object').forEach((el) => {
    const src = el.getAttribute('src') || el.getAttribute('data') || '';
    const typeAttr = (el.getAttribute('type') || '').toLowerCase();
    if (typeAttr.startsWith('video/') || looksLikeVideoUrl(src) || isVideoIframe(src)) {
      record('embedObject', src);
    }
  });

  // 6. Direct anchor links to video files
  doc.querySelectorAll('a[href]').forEach((el) => {
    const href = el.getAttribute('href') || '';
    if (looksLikeVideoUrl(href)) record('directLink', href);
  });

  const count = details.length;
  return { count, hasVideo: count > 0, breakdown, details };
}

/**
 * Convenience wrapper for the browser: parse an HTML string with the native
 * DOMParser, then detect. Not used by Node tests (they pass a document).
 * @param {string} html
 */
export function detectVideos(html) {
  if (typeof DOMParser === 'undefined') {
    throw new Error('detectVideos(html) requires a DOMParser; use detectVideosFromDocument in Node.');
  }
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  return detectVideosFromDocument(doc);
}
