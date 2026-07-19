import test from 'node:test';
import assert from 'node:assert';

import { readCapped } from '../assets/proxy.js';

// Build a streamed Response whose body emits `chunks` of `chunkSize` bytes each.
function streamedResponse(totalBytes, chunkSize) {
  let sent = 0;
  let cancelled = false;
  const stream = new ReadableStream({
    pull(controller) {
      if (sent >= totalBytes) {
        controller.close();
        return;
      }
      const n = Math.min(chunkSize, totalBytes - sent);
      controller.enqueue(new Uint8Array(n).fill(97)); // 'a'
      sent += n;
    },
    cancel() {
      cancelled = true;
    },
  });
  const res = new Response(stream);
  return { res, wasCancelled: () => cancelled };
}

test('readCapped stops at the byte cap and cancels the stream', async () => {
  const { res, wasCancelled } = streamedResponse(1_000_000, 50_000);
  const controller = new AbortController();
  const html = await readCapped(res, 200_000, controller);
  // Should stop at ~cap (within one chunk), not read the full 1 MB.
  assert.ok(html.length >= 200_000, `got ${html.length}`);
  assert.ok(html.length < 300_000, `read too much: ${html.length}`);
  assert.ok(wasCancelled(), 'stream should have been cancelled early');
});

test('readCapped reads the whole body when under the cap', async () => {
  const { res } = streamedResponse(120_000, 40_000);
  const controller = new AbortController();
  const html = await readCapped(res, 1_000_000, controller);
  assert.strictEqual(html.length, 120_000);
});

test('readCapped with no cap reads everything', async () => {
  const { res } = streamedResponse(500_000, 100_000);
  const controller = new AbortController();
  const html = await readCapped(res, 0, controller);
  assert.strictEqual(html.length, 500_000);
});
