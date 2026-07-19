// URL + slug generation. Universal: runs in the browser and in Node (>=20),
// both of which expose a Web Crypto `crypto` global.

// 6 characters, letters OR numbers, upper and lower case.
// No dashes. 62-character alphabet => 62^6 ≈ 56.8 billion combinations.
export const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export const SLUG_LENGTH = 6;

function randomBytes(n) {
  const arr = new Uint8Array(n);
  (globalThis.crypto || crypto).getRandomValues(arr);
  return arr;
}

/**
 * Generate one slug: 6 alphanumeric characters (A–Z a–z 0–9), no dashes.
 * @returns {string}
 */
export function generateSlug() {
  const bytes = randomBytes(SLUG_LENGTH);
  let slug = '';
  for (let i = 0; i < SLUG_LENGTH; i += 1) {
    slug += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return slug;
}

/**
 * Normalize a user-supplied base into an origin like "https://example.com".
 * Accepts "example.com", "http://example.com/", "https://example.com/path"
 * (any path is discarded). Rejects non-http(s) schemes.
 * @param {string} rawBase
 * @returns {string} origin with no trailing slash
 */
export function normalizeBase(rawBase) {
  if (typeof rawBase !== 'string' || rawBase.trim() === '') {
    throw new Error('A base URL is required.');
  }
  let candidate = rawBase.trim();
  // Only assume https:// when no scheme is present; keep an existing scheme
  // (e.g. ftp://) so the protocol check below can reject it.
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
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
export function generateUrls(rawBase, count) {
  const origin = normalizeBase(rawBase);
  const n = Number(count);
  if (!Number.isInteger(n) || n < 1) {
    throw new Error('Count must be a whole number of at least 1.');
  }

  const seen = new Set();
  const results = [];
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
