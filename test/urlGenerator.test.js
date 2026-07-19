'use strict';

const test = require('node:test');
const assert = require('node:assert');

const {
  generateSlug,
  normalizeBase,
  generateUrls,
  ALPHABET,
} = require('../lib/urlGenerator');

test('generateSlug produces 6 letters, no digits or dashes', () => {
  for (let i = 0; i < 500; i += 1) {
    const slug = generateSlug();
    assert.strictEqual(slug.length, 6);
    assert.match(slug, /^[A-Za-z]{6}$/);
    for (const ch of slug) assert.ok(ALPHABET.includes(ch));
  }
});

test('normalizeBase adds https and strips paths', () => {
  assert.strictEqual(normalizeBase('example.com'), 'https://example.com');
  assert.strictEqual(normalizeBase('http://example.com/'), 'http://example.com');
  assert.strictEqual(normalizeBase('https://example.com/some/path?q=1'), 'https://example.com');
  assert.strictEqual(normalizeBase('  example.com  '), 'https://example.com');
});

test('normalizeBase rejects bad input', () => {
  assert.throws(() => normalizeBase(''));
  assert.throws(() => normalizeBase('   '));
  assert.throws(() => normalizeBase('ftp://example.com'));
});

test('generateUrls builds count unique /a/{slug} urls', () => {
  const urls = generateUrls('example.com', 25);
  assert.strictEqual(urls.length, 25);
  const slugs = new Set(urls.map((u) => u.slug));
  assert.strictEqual(slugs.size, 25);
  for (const { url, slug } of urls) {
    assert.strictEqual(url, `https://example.com/a/${slug}`);
    assert.match(url, /^https:\/\/example\.com\/a\/[A-Za-z]{6}$/);
  }
});

test('generateUrls validates count', () => {
  assert.throws(() => generateUrls('example.com', 0));
  assert.throws(() => generateUrls('example.com', -3));
  assert.throws(() => generateUrls('example.com', 2.5));
});
