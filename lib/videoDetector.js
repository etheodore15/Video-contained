'use strict';

const cheerio = require('cheerio');

// Hosts whose iframe embeds are video players.
const VIDEO_IFRAME_HOSTS = [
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
const VIDEO_EXTENSIONS = [
  '.mp4',
  '.m4v',
  '.webm',
  '.ogv',
  '.mov',
  '.mkv',
  '.avi',
  '.flv',
  '.m3u8',
  '.mpd',
];

function hostnameOf(value) {
  try {
    return new URL(value, 'https://placeholder.invalid').hostname.toLowerCase();
  } catch {
    return '';
  }
}

function looksLikeVideoUrl(value) {
  if (!value) return false;
  let path = value.toLowerCase();
  try {
    path = new URL(value, 'https://placeholder.invalid').pathname.toLowerCase();
  } catch {
    /* fall back to raw string matching below */
  }
  return VIDEO_EXTENSIONS.some((ext) => path.endsWith(ext) || path.includes(`${ext}?`));
}

function isVideoIframe(src) {
  if (!src) return false;
  const host = hostnameOf(src);
  const full = src.toLowerCase();
  return VIDEO_IFRAME_HOSTS.some((h) => host.endsWith(h) || full.includes(h));
}

/**
 * Analyze an HTML document and count the videos it embeds.
 *
 * A "video" is any of: a <video> element, a video-hosting <iframe>,
 * an Open Graph / Twitter player video, a JSON-LD VideoObject, an
 * <embed>/<object> pointing at a video, or a direct link to a video file.
 * Each distinct source is counted once.
 *
 * @param {string} html
 * @returns {{ count: number, hasVideo: boolean, breakdown: object, details: Array }}
 */
function detectVideos(html) {
  const breakdown = {
    videoTag: 0,
    iframe: 0,
    openGraph: 0,
    jsonLd: 0,
    embedObject: 0,
    directLink: 0,
  };
  const details = [];
  // Dedupe by a normalized source key so the same video referenced two
  // ways (e.g. <video> + og:video) is not double-counted.
  const seen = new Set();

  if (typeof html !== 'string' || html.trim() === '') {
    return { count: 0, hasVideo: false, breakdown, details };
  }

  const $ = cheerio.load(html);

  const record = (kind, source) => {
    const key = `${kind}::${(source || '').trim().toLowerCase()}`;
    if (source && seen.has(`src::${source.trim().toLowerCase()}`)) return;
    if (seen.has(key)) return;
    seen.add(key);
    if (source) seen.add(`src::${source.trim().toLowerCase()}`);
    breakdown[kind] += 1;
    details.push({ kind, source: source || null });
  };

  // 1. <video> elements
  $('video').each((_, el) => {
    const $el = $(el);
    const src =
      $el.attr('src') ||
      $el.find('source').first().attr('src') ||
      $el.attr('data-src') ||
      '';
    record('videoTag', src);
  });

  // 2. video-hosting <iframe> embeds
  $('iframe').each((_, el) => {
    const src = $(el).attr('src') || $(el).attr('data-src') || '';
    if (isVideoIframe(src)) record('iframe', src);
  });

  // 3. Open Graph & Twitter player video meta tags
  $('meta').each((_, el) => {
    const $el = $(el);
    const prop = ($el.attr('property') || $el.attr('name') || '').toLowerCase();
    const content = $el.attr('content') || '';
    if (!content) return;
    if (
      prop === 'og:video' ||
      prop === 'og:video:url' ||
      prop === 'og:video:secure_url' ||
      prop === 'twitter:player' ||
      prop === 'twitter:player:stream'
    ) {
      record('openGraph', content);
    }
  });

  // 4. JSON-LD VideoObject
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).contents().text();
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
  $('embed, object').each((_, el) => {
    const $el = $(el);
    const src = $el.attr('src') || $el.attr('data') || '';
    const typeAttr = ($el.attr('type') || '').toLowerCase();
    if (typeAttr.startsWith('video/') || looksLikeVideoUrl(src) || isVideoIframe(src)) {
      record('embedObject', src);
    }
  });

  // 6. Direct anchor links to video files
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href') || '';
    if (looksLikeVideoUrl(href)) record('directLink', href);
  });

  const count = details.length;
  return { count, hasVideo: count > 0, breakdown, details };
}

module.exports = {
  detectVideos,
  looksLikeVideoUrl,
  isVideoIframe,
  VIDEO_IFRAME_HOSTS,
  VIDEO_EXTENSIONS,
};
