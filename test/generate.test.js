import test from 'node:test';
import assert from 'node:assert';

import { generateSlug, normalizeBase, generateUrls, ALPHABET } from '../assets/generate.js';

test('generateSlug produces 6 alphanumeric chars, no dashes', () => {
  for (let i = 0; i < 500; i += 1) {
    const slug = generateSlug();
    assert.strictEqual(slug.length, 6);
    assert.match(slug, /^[A-Za-z0-9]{6}$/);
    for (const ch of slug) assert.ok(ALPHABET.includes(ch));
  }
});

test('alphabet is letters and numbers, upper and lower case', () => {
  assert.strictEqual(ALPHABET.length, 62);
  assert.ok(/[A-Z]/.test(ALPHABET) && /[a-z]/.test(ALPHABET) && /[0-9]/.test(ALPHABET));
  assert.ok(!ALPHABET.includes('-'));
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
  assert.strictEqual(new Set(urls.map((u) => u.slug)).size, 25);
  for (const { url, slug } of urls) {
    assert.strictEqual(url, `https://example.com/a/${slug}`);
    assert.match(url, /^https:\/\/example\.com\/a\/[A-Za-z0-9]{6}$/);
  }
});

test('generateUrls validates count', () => {
  assert.throws(() => generateUrls('example.com', 0));
  assert.throws(() => generateUrls('example.com', -3));
  assert.throws(() => generateUrls('example.com', 2.5));
});
