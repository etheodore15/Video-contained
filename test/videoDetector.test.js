'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { detectVideos, looksLikeVideoUrl, isVideoIframe } = require('../lib/videoDetector');

test('empty / non-html input finds no videos', () => {
  assert.strictEqual(detectVideos('').count, 0);
  assert.strictEqual(detectVideos('<p>hello</p>').count, 0);
  assert.strictEqual(detectVideos(null).hasVideo, false);
});

test('counts <video> elements', () => {
  const html = `
    <video src="a.mp4"></video>
    <video><source src="b.webm" /></video>`;
  const r = detectVideos(html);
  assert.strictEqual(r.count, 2);
  assert.strictEqual(r.breakdown.videoTag, 2);
  assert.ok(r.hasVideo);
});

test('counts video-host iframes but ignores non-video iframes', () => {
  const html = `
    <iframe src="https://www.youtube.com/embed/abc123"></iframe>
    <iframe src="https://player.vimeo.com/video/999"></iframe>
    <iframe src="https://maps.google.com/embed"></iframe>`;
  const r = detectVideos(html);
  assert.strictEqual(r.breakdown.iframe, 2);
  assert.strictEqual(r.count, 2);
});

test('counts Open Graph and Twitter player videos', () => {
  const html = `
    <meta property="og:video" content="https://cdn.example.com/v.mp4" />
    <meta name="twitter:player" content="https://example.com/player" />`;
  const r = detectVideos(html);
  assert.strictEqual(r.breakdown.openGraph, 2);
});

test('counts JSON-LD VideoObject', () => {
  const html = `<script type="application/ld+json">
    {"@context":"https://schema.org","@type":"VideoObject","name":"Clip","contentUrl":"https://x/y.mp4"}
  </script>`;
  const r = detectVideos(html);
  assert.strictEqual(r.breakdown.jsonLd, 1);
});

test('counts direct video-file links', () => {
  const html = `<a href="/media/movie.mp4">download</a><a href="/page.html">other</a>`;
  const r = detectVideos(html);
  assert.strictEqual(r.breakdown.directLink, 1);
});

test('does not double-count the same source across detectors', () => {
  const html = `
    <video src="https://cdn.example.com/clip.mp4"></video>
    <meta property="og:video" content="https://cdn.example.com/clip.mp4" />`;
  const r = detectVideos(html);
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
  const html = `<html><body><h1>No media here</h1><img src="x.png" /></body></html>`;
  const r = detectVideos(html);
  assert.strictEqual(r.count, 0);
  assert.strictEqual(r.hasVideo, false);
});
