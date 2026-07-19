'use strict';

const path = require('path');
const express = require('express');

const { generateUrls, normalizeBase } = require('./lib/urlGenerator');
const { detectVideos } = require('./lib/videoDetector');
const { fetchPage } = require('./lib/fetchPage');

const app = express();
const PORT = process.env.PORT || 3000;

// Hard limits so a single request can't exhaust the server.
const MAX_URLS = Number(process.env.MAX_URLS || 100);
const CONCURRENCY = Number(process.env.CONCURRENCY || 8);
const FETCH_TIMEOUT_MS = Number(process.env.FETCH_TIMEOUT_MS || 12000);

app.use(express.json({ limit: '16kb' }));
app.use(express.static(path.join(__dirname, 'public')));

/**
 * Run async `worker` over `items` with a fixed concurrency pool,
 * preserving input order in the results.
 */
async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = new Array(Math.min(limit, items.length)).fill(null).map(async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

async function processOne({ slug, url }) {
  const page = await fetchPage(url, { timeoutMs: FETCH_TIMEOUT_MS });
  if (!page.html) {
    return {
      slug,
      url,
      finalUrl: page.finalUrl || url,
      status: page.status,
      reachable: page.ok,
      error: page.error,
      hasVideo: false,
      videoCount: 0,
      breakdown: null,
      elapsedMs: Math.round(page.elapsedMs),
    };
  }

  const detection = detectVideos(page.html);
  return {
    slug,
    url,
    finalUrl: page.finalUrl || url,
    status: page.status,
    reachable: page.ok,
    error: page.ok ? null : page.error,
    hasVideo: detection.hasVideo,
    videoCount: detection.count,
    breakdown: detection.breakdown,
    elapsedMs: Math.round(page.elapsedMs),
  };
}

app.post('/api/check', async (req, res) => {
  const { base, count } = req.body || {};

  let origin;
  try {
    origin = normalizeBase(base);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  const requested = Number(count);
  if (!Number.isInteger(requested) || requested < 1) {
    return res.status(400).json({ error: 'Count must be a whole number of at least 1.' });
  }
  if (requested > MAX_URLS) {
    return res.status(400).json({ error: `Count may not exceed ${MAX_URLS}.` });
  }

  let targets;
  try {
    targets = generateUrls(origin, requested);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  const startedAt = Date.now();
  const results = await mapWithConcurrency(targets, CONCURRENCY, processOne);

  const summary = {
    origin,
    requested,
    processed: results.length,
    withVideo: results.filter((r) => r.hasVideo).length,
    reachable: results.filter((r) => r.reachable).length,
    totalVideos: results.reduce((sum, r) => sum + r.videoCount, 0),
    elapsedMs: Date.now() - startedAt,
  };

  return res.json({ summary, results });
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', maxUrls: MAX_URLS });
});

// Only start listening when run directly (keeps the app importable for tests).
if (require.main === module) {
  app.listen(PORT, () => {
    // eslint-disable-next-line no-console
    console.log(`video-contained listening on http://localhost:${PORT}`);
  });
}

module.exports = app;
