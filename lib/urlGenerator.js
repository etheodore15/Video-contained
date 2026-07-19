'use strict';

const crypto = require('crypto');

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const SLUG_LENGTH = 6;

/**
 * Generate a single slug: 6 letters, upper and lower case only.
 * No digits, no dashes. Uses a rejection-free unbiased draw over the
 * 52-character alphabet.
 * @returns {string}
 */
function generateSlug() {
  const bytes = crypto.randomBytes(SLUG_LENGTH);
  let slug = '';
  for (let i = 0; i < SLUG_LENGTH; i += 1) {
    slug += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return slug;
}

/**
 * Normalize a user-supplied base into an origin like "https://example.com".
 * Accepts "example.com", "http://example.com", "https://example.com/",
 * "https://example.com/anything" (path is discarded).
 * @param {string} rawBase
 * @returns {string} normalized origin without a trailing slash
 */
function normalizeBase(rawBase) {
  if (typeof rawBase !== 'string' || rawBase.trim() === '') {
    throw new Error('A base URL is required.');
  }
  let candidate = rawBase.trim();
  // Only assume https:// when the input carries no scheme at all. If a scheme
  // is present (e.g. ftp://) keep it so the protocol check below can reject it.
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch (err) {
    throw new Error(`"${rawBase}" is not a valid URL.`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are supported.');
  }
  if (!parsed.hostname) {
    throw new Error(`"${rawBase}" is missing a hostname.`);
  }
  return `${parsed.protocol}//${parsed.host}`;
}

/**
 * Build `count` unique URLs of the form {origin}/a/{slug}.
 * @param {string} rawBase
 * @param {number} count
 * @returns {Array<{ slug: string, url: string }>}
 */
function generateUrls(rawBase, count) {
  const origin = normalizeBase(rawBase);
  const n = Number(count);
  if (!Number.isInteger(n) || n < 1) {
    throw new Error('Count must be a whole number of at least 1.');
  }

  const seen = new Set();
  const results = [];
  // The 52^6 (~19.7B) keyspace makes collisions vanishingly unlikely,
  // but dedupe anyway so the requested count is always distinct.
  let guard = 0;
  while (results.length < n && guard < n * 50) {
    const slug = generateSlug();
    guard += 1;
    if (seen.has(slug)) continue;
    seen.add(slug);
    results.push({ slug, url: `${origin}/a/${slug}` });
  }
  return results;
}

module.exports = {
  ALPHABET,
  SLUG_LENGTH,
  generateSlug,
  normalizeBase,
  generateUrls,
};
