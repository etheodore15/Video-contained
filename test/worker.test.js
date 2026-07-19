import test from 'node:test';
import assert from 'node:assert';

import { normalizeWorkerResult, validWorkerUrl } from '../assets/worker.js';

test('normalizeWorkerResult maps a successful response', () => {
  const r = normalizeWorkerResult({
    ok: true, reachable: true, status: 200, hasVideo: true, videoCount: 2,
    breakdown: { videoTag: 1, iframe: 1, openGraph: 0, jsonLd: 0, embedObject: 0, directLink: 0 },
  });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.reachable, true);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.videoCount, 2);
  assert.strictEqual(r.hasVideo, true);
  assert.strictEqual(r.error, null);
});

test('normalizeWorkerResult derives hasVideo from count and handles errors', () => {
  const r = normalizeWorkerResult({ ok: true, reachable: true, status: 200, videoCount: 3 });
  assert.strictEqual(r.hasVideo, true);

  const e = normalizeWorkerResult({ ok: false, error: 'boom' });
  assert.strictEqual(e.ok, false);
  assert.strictEqual(e.hasVideo, false);
  assert.strictEqual(e.videoCount, 0);
  assert.strictEqual(e.error, 'boom');

  const missing = normalizeWorkerResult({ ok: false });
  assert.strictEqual(missing.error, 'Worker error');
});

test('validWorkerUrl accepts http(s) and normalizes trailing slash', () => {
  assert.strictEqual(
    validWorkerUrl('https://w.example.workers.dev/'),
    'https://w.example.workers.dev',
  );
  assert.strictEqual(
    validWorkerUrl('  https://w.example.workers.dev  '),
    'https://w.example.workers.dev',
  );
});

test('validWorkerUrl rejects blanks and bad schemes', () => {
  assert.strictEqual(validWorkerUrl(''), null);
  assert.strictEqual(validWorkerUrl('   '), null);
  assert.strictEqual(validWorkerUrl('ftp://x'), null);
  assert.strictEqual(validWorkerUrl('not a url'), null);
});
