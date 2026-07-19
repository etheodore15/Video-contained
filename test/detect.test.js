import test from 'node:test';
import assert from 'node:assert';
import { parseHTML } from 'linkedom';

import {
  detectVideosFromDocument,
  looksLikeVideoUrl,
  isVideoIframe,
} from '../assets/detect.js';

function detect(html) {
  const { document } = parseHTML(`<!doctype html><html><body>${html}</body></html>`);
  return detectVideosFromDocument(document);
}

test('empty / no-video input finds no videos', () => {
  assert.strictEqual(detect('').count, 0);
  assert.strictEqual(detect('<p>hello</p>').count, 0);
  assert.strictEqual(detectVideosFromDocument(null).hasVideo, false);
});

test('counts <video> elements', () => {
  const r = detect('<video src="a.mp4"></video><video><source src="b.webm" /></video>');
  assert.strictEqual(r.count, 2);
  assert.strictEqual(r.breakdown.videoTag, 2);
  assert.ok(r.hasVideo);
});

test('counts video-host iframes, ignores non-video iframes', () => {
  const r = detect(`
    <iframe src="https://www.youtube.com/embed/abc123"></iframe>
    <iframe src="https://player.vimeo.com/video/999"></iframe>
    <iframe src="https://maps.google.com/embed"></iframe>`);
  assert.strictEqual(r.breakdown.iframe, 2);
  assert.strictEqual(r.count, 2);
});

test('counts Open Graph and Twitter player videos', () => {
  const { document } = parseHTML(`<!doctype html><html><head>
    <meta property="og:video" content="https://cdn.example.com/v.mp4" />
    <meta name="twitter:player" content="https://example.com/player" />
    </head><body></body></html>`);
  const r = detectVideosFromDocument(document);
  assert.strictEqual(r.breakdown.openGraph, 2);
});

test('counts JSON-LD VideoObject', () => {
  const r = detect(`<script type="application/ld+json">
    {"@context":"https://schema.org","@type":"VideoObject","name":"Clip","contentUrl":"https://x/y.mp4"}
  </script>`);
  assert.strictEqual(r.breakdown.jsonLd, 1);
});

test('counts direct video-file links', () => {
  const r = detect('<a href="/media/movie.mp4">download</a><a href="/page.html">other</a>');
  assert.strictEqual(r.breakdown.directLink, 1);
});

test('does not double-count the same source across detectors', () => {
  const { document } = parseHTML(`<!doctype html><html><head>
    <meta property="og:video" content="https://cdn.example.com/clip.mp4" />
    </head><body>
    <video src="https://cdn.example.com/clip.mp4"></video>
    </body></html>`);
  const r = detectVideosFromDocument(document);
  assert.strictEqual(r.count, 1);
});

test('looksLikeVideoUrl and isVideoIframe helpers', () => {
  assert.ok(looksLikeVideoUrl('https://x.com/a.mp4'));
  assert.ok(looksLikeVideoUrl('/stream/index.m3u8'));
  assert.ok(!looksLikeVideoUrl('/index.html'));
  assert.ok(isVideoIframe('https://youtu.be/abc'));
  assert.ok(!isVideoIframe('https://example.com/embed'));
});

test('page with no videos reports zero', () => {
  const r = detect('<h1>No media here</h1><img src="x.png" />');
  assert.strictEqual(r.count, 0);
  assert.strictEqual(r.hasVideo, false);
});
