// Video Contained — headless rendering backend
//
// Loads each URL in a real headless browser so the page's OWN JavaScript runs
// (nothing reverse-engineered or bypassed), then detects videos on the RENDERED
// DOM. This catches videos that a static source scan misses because they're
// injected by client-side scripts (SPAs, file hosts, etc.).
//
// It speaks the same JSON API as the Cloudflare Worker, so it drops into the
// app's "Cloudflare Worker URL" field. Run it against URLs you own or are
// authorized to check.
//
// Run from inside the repo (it reuses ../assets/detect.js):
//   cd renderer && npm install && npx playwright install chromium && node server.js

import http from 'node:http';
import { chromium } from 'playwright';
import { parseHTML } from 'linkedom';
import { detectVideosFromDocument, VIDEO_EXTENSIONS } from '../assets/detect.js';

const PORT = Number(process.env.PORT || 8787);
const NAV_TIMEOUT = Number(process.env.NAV_TIMEOUT_MS || 30000);
const SETTLE_MS = Number(process.env.SETTLE_MS || 1500);
// Cap concurrent renders so a small host (e.g. Render's free 512 MB) doesn't OOM.
const MAX_CONCURRENCY = Number(process.env.MAX_CONCURRENCY || 2);

let active = 0;
const waiters = [];
function acquire() {
  if (active < MAX_CONCURRENCY) {
    active += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => waiters.push(resolve));
}
function release() {
  const next = waiters.shift();
  if (next) next();
  else active -= 1;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': '*',
};

// Reuse the app's video-file extensions to find filenames shown in a rendered
// file listing (e.g. "holiday.mp4" as a row of text on a file-host page).
const EXT_RE = new RegExp(
  `[\\w%.\\-]+\\.(${VIDEO_EXTENSIONS.map((e) => e.replace('.', '')).join('|')})(\\b|\\?)`,
  'gi',
);

let browserPromise = null;
function getBrowser() {
  if (!browserPromise) {
    // CHROMIUM_PATH lets you point at an existing Chromium/Chrome instead of the
    // one Playwright manages (handy if `playwright install` isn't run).
    const executablePath = process.env.CHROMIUM_PATH || undefined;
    browserPromise = chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  }
  return browserPromise;
}

function isBlockedHost(hostname) {
  const host = (hostname || '').toLowerCase();
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    const p = host.split('.').map(Number);
    if (p.some((n) => n > 255)) return true;
    const [a, b] = p;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (host.includes(':')) {
    if (host === '::1' || host === '::') return true;
    if (host.startsWith('fe80') || host.startsWith('fc') || host.startsWith('fd')) return true;
  }
  return false;
}

function countFilenameMatches(text) {
  const seen = new Set();
  let m;
  EXT_RE.lastIndex = 0;
  // eslint-disable-next-line no-cond-assign
  while ((m = EXT_RE.exec(text))) {
    const key = m[0].toLowerCase();
    if (!seen.has(key)) seen.add(key);
  }
  return seen;
}

export async function scanUrl(target) {
  const started = Date.now();
  const browser = await getBrowser();
  const context = await browser.newContext({
    userAgent:
      'Mozilla/5.0 (compatible; VideoContainedRenderer/1.0; +https://github.com/etheodore15/Video-contained)',
  });
  const page = await context.newPage();
  try {
    let resp;
    try {
      resp = await page.goto(target, { waitUntil: 'networkidle', timeout: NAV_TIMEOUT });
    } catch {
      resp = await page.goto(target, { waitUntil: 'domcontentloaded', timeout: NAV_TIMEOUT });
    }
    const status = resp ? resp.status() : null;
    if (SETTLE_MS) await page.waitForTimeout(SETTLE_MS);

    const html = await page.content();
    // Visible text + filename-bearing attributes, for file-listing detection.
    const extras = await page.evaluate(() => {
      const parts = [document.body ? document.body.innerText : ''];
      const sel = '[download],[title],[aria-label],[data-name],[data-filename],[data-file]';
      for (const el of document.querySelectorAll(sel)) {
        for (const a of ['download', 'title', 'aria-label', 'data-name', 'data-filename', 'data-file']) {
          const v = el.getAttribute(a);
          if (v) parts.push(v);
        }
      }
      return parts.join('\n');
    });

    const { document: doc } = parseHTML(html);
    const det = detectVideosFromDocument(doc);
    const breakdown = { ...det.breakdown, fileListing: 0 };

    // Count video filenames in visible text that weren't already found as a
    // <video>/link source, so a rendered file row like "clip.mp4" is detected.
    const alreadyFound = new Set(
      det.details.map((d) => (d.source || '').toLowerCase()).filter(Boolean),
    );
    const filenames = countFilenameMatches(extras);
    for (const fn of filenames) {
      if (![...alreadyFound].some((s) => s.includes(fn))) breakdown.fileListing += 1;
    }

    const videoCount = Object.values(breakdown).reduce((a, b) => a + b, 0);
    return {
      ok: true,
      url: target,
      finalUrl: page.url(),
      status,
      reachable: status != null && status >= 200 && status < 400,
      hasVideo: videoCount > 0,
      videoCount,
      breakdown,
      rendered: true,
      elapsedMs: Date.now() - started,
    };
  } finally {
    await page.close().catch(() => {});
    await context.close().catch(() => {});
  }
}

const server = http.createServer(async (req, res) => {
  const send = (obj, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...CORS });
    res.end(JSON.stringify(obj));
  };

  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS);
    res.end();
    return;
  }

  const reqUrl = new URL(req.url, `http://localhost:${PORT}`);
  if (reqUrl.pathname === '/health') return send({ status: 'ok' });

  const target = reqUrl.searchParams.get('url');
  if (!target) return send({ ok: false, error: 'Missing "url" query parameter.' }, 400);

  let parsed;
  try {
    parsed = new URL(target);
  } catch {
    return send({ ok: false, url: target, error: 'Invalid URL.' }, 400);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return send({ ok: false, url: target, error: 'Only http and https URLs are supported.' }, 400);
  }
  if (isBlockedHost(parsed.hostname)) {
    return send({ ok: false, url: target, error: 'Refusing to fetch a private or local host.' }, 400);
  }

  await acquire();
  try {
    const result = await scanUrl(target);
    return send(result);
  } catch (err) {
    return send({
      ok: false,
      url: target,
      reachable: false,
      status: null,
      error: err && err.message ? err.message : 'Render failed',
    });
  } finally {
    release();
  }
});

// Start only when run directly (keeps scanUrl importable for tests).
const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  server.listen(PORT, () => {
    // eslint-disable-next-line no-console
    console.log(`Video Contained renderer listening on http://localhost:${PORT}`);
    console.log('Paste that URL into the app\'s "Cloudflare Worker URL" field.');
  });
}

export { server };

