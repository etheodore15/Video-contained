'use strict';

const dns = require('dns').promises;
const net = require('net');

const DEFAULT_TIMEOUT_MS = 12000;
const MAX_BYTES = 3 * 1024 * 1024; // 3 MB cap on downloaded HTML

/**
 * Return true if an IP address is private, loopback, link-local, or
 * otherwise not safe to fetch from a public service (basic SSRF guard).
 * @param {string} ip
 * @returns {boolean}
 */
function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true; // link-local
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fe80')) return true; // link-local
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // unique local
    // IPv4-mapped IPv6 (::ffff:a.b.c.d)
    const mapped = lower.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    return false;
  }
  return false;
}

/**
 * Resolve a hostname and reject if any resolved address is private.
 * @param {string} hostname
 */
async function assertPublicHost(hostname) {
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new Error('Refusing to fetch a private or reserved IP address.');
    }
    return;
  }
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower.endsWith('.localhost') || lower.endsWith('.local')) {
    throw new Error('Refusing to fetch a local hostname.');
  }
  let addresses;
  try {
    addresses = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error('Could not resolve host.');
  }
  if (addresses.some((a) => isPrivateIp(a.address))) {
    throw new Error('Host resolves to a private or reserved address.');
  }
}

/**
 * Fetch a URL's HTML with a timeout, size cap, and SSRF guard.
 * Never throws for HTTP/network errors — returns a structured result.
 *
 * @param {string} url
 * @param {{ timeoutMs?: number }} [opts]
 * @returns {Promise<{ ok: boolean, status: number|null, html: string|null,
 *   contentType: string|null, error: string|null, finalUrl: string|null,
 *   elapsedMs: number }>}
 */
async function fetchPage(url, opts = {}) {
  const timeoutMs = opts.timeoutMs || DEFAULT_TIMEOUT_MS;
  const startedAt = process.hrtime.bigint();
  const elapsed = () => Number(process.hrtime.bigint() - startedAt) / 1e6;

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return {
      ok: false, status: null, html: null, contentType: null,
      error: 'Invalid URL.', finalUrl: null, elapsedMs: elapsed(),
    };
  }

  try {
    await assertPublicHost(parsed.hostname);
  } catch (err) {
    return {
      ok: false, status: null, html: null, contentType: null,
      error: err.message, finalUrl: null, elapsedMs: elapsed(),
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (compatible; VideoContainedBot/1.0; +https://github.com/etheodore15/video-contained)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });

    const contentType = res.headers.get('content-type');
    const isHtml = !contentType || /text\/html|xml|xhtml/i.test(contentType);

    if (!isHtml) {
      return {
        ok: res.ok, status: res.status, html: null, contentType,
        error: res.ok ? 'Not an HTML document.' : `HTTP ${res.status}`,
        finalUrl: res.url || url, elapsedMs: elapsed(),
      };
    }

    // Stream and cap the body size.
    const reader = res.body ? res.body.getReader() : null;
    let html = '';
    if (reader) {
      const decoder = new TextDecoder();
      let received = 0;
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.length;
        html += decoder.decode(value, { stream: true });
        if (received >= MAX_BYTES) {
          try { await reader.cancel(); } catch { /* ignore */ }
          break;
        }
      }
      html += decoder.decode();
    } else {
      html = await res.text();
    }

    return {
      ok: res.ok,
      status: res.status,
      html,
      contentType,
      error: res.ok ? null : `HTTP ${res.status}`,
      finalUrl: res.url || url,
      elapsedMs: elapsed(),
    };
  } catch (err) {
    const isAbort = err && (err.name === 'AbortError' || err.code === 'ABORT_ERR');
    return {
      ok: false, status: null, html: null, contentType: null,
      error: isAbort ? `Timed out after ${timeoutMs} ms` : (err.message || 'Fetch failed'),
      finalUrl: null, elapsedMs: elapsed(),
    };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { fetchPage, isPrivateIp, assertPublicHost, MAX_BYTES };
