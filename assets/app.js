import { generateUrls, urlToTarget, parseUrlList } from './generate.js';
import { detectVideos } from './detect.js';
import { fetchViaProxy, PROXIES } from './proxy.js';
import { fetchViaWorker, validWorkerUrl } from './worker.js';

const WORKER_STORAGE_KEY = 'vc.workerUrl';

const MAX_URLS = 100;
const CONCURRENCY = 6; // parallel fetches; kept modest so public proxies don't rate-limit

// --- element refs ---
const singleForm = document.getElementById('single-form');
const singleUrl = document.getElementById('single-url');
const listForm = document.getElementById('list-form');
const urlListInput = document.getElementById('url-list');
const batchForm = document.getElementById('check-form');
const baseInput = document.getElementById('base');
const countInput = document.getElementById('count');
const submitBtn = document.getElementById('submit-btn');
const proxySelect = document.getElementById('proxy');
const depthSelect = document.getElementById('depth');
const workerInput = document.getElementById('worker');
const statusEl = document.getElementById('status');
const resultsSection = document.getElementById('results-section');
const summaryEl = document.getElementById('summary');
const bodyEl = document.getElementById('results-body');
const filterText = document.getElementById('filter-text');
const sortBy = document.getElementById('sort-by');
const chips = Array.from(document.querySelectorAll('.chip'));
const emptyFilter = document.getElementById('empty-filter');
const hostPreview = document.querySelector('.host-preview');
const exampleBtns = Array.from(document.querySelectorAll('.example'));

let allResults = [];
let activeFilter = 'all';
let running = false;

const VIA_LABELS = {
  videoTag: '<video>',
  iframe: 'iframe embed',
  openGraph: 'og:video',
  jsonLd: 'JSON-LD',
  embedObject: 'embed/object',
  directLink: 'video link',
  fileListing: 'video file',
};

// --- helpers ---
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function setStatus(message, kind) {
  if (!message) {
    statusEl.hidden = true;
    statusEl.innerHTML = '';
    return;
  }
  statusEl.hidden = false;
  statusEl.className = `status ${kind || ''}`.trim();
  statusEl.innerHTML =
    kind === 'working' ? `<span class="spinner"></span>${escapeHtml(message)}` : escapeHtml(message);
}

function statusBadge(r) {
  if (r.reachable) return `<span class="badge ok">HTTP ${r.status ?? 'OK'}</span>`;
  if (r.status) return `<span class="badge err">HTTP ${r.status}</span>`;
  return `<span class="badge warn">${escapeHtml(r.error || 'unreachable')}</span>`;
}

function viaText(r) {
  if (!r.breakdown || r.videoCount === 0) return '—';
  return Object.entries(r.breakdown)
    .filter(([, n]) => n > 0)
    .map(([kind, n]) => `${VIA_LABELS[kind] || kind}${n > 1 ? ` ×${n}` : ''}`)
    .join(', ');
}

function matchesFilter(r) {
  const text = filterText.value.trim().toLowerCase();
  if (text && !`${r.slug} ${r.url}`.toLowerCase().includes(text)) return false;
  switch (activeFilter) {
    case 'video':
      return r.hasVideo;
    case 'novideo':
      return !r.hasVideo && r.reachable;
    case 'reachable':
      return r.reachable;
    case 'error':
      return !r.reachable;
    default:
      return true;
  }
}

function sortResults(list) {
  const copy = [...list];
  switch (sortBy.value) {
    case 'videos-desc':
      copy.sort((a, b) => b.videoCount - a.videoCount);
      break;
    case 'videos-asc':
      copy.sort((a, b) => a.videoCount - b.videoCount);
      break;
    case 'slug':
      copy.sort((a, b) => a.slug.localeCompare(b.slug));
      break;
    default:
      break;
  }
  return copy;
}

function renderRows() {
  const filtered = sortResults(allResults.filter(matchesFilter));
  bodyEl.innerHTML = filtered
    .map((r) => {
      const countClass = r.hasVideo ? 'has' : 'none';
      return `
        <tr>
          <td class="slug">${escapeHtml(r.slug)}</td>
          <td class="url-cell">
            <a href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.url)}</a>
          </td>
          <td>${statusBadge(r)}</td>
          <td class="num"><span class="videos-count ${countClass}">${r.videoCount}</span></td>
          <td class="via">${escapeHtml(viaText(r))}</td>
        </tr>`;
    })
    .join('');
  emptyFilter.hidden = filtered.length > 0;
}

function renderSummary(summary) {
  const stats = [
    { num: summary.processed, lbl: 'URLs checked' },
    { num: summary.withVideo, lbl: 'With video' },
    { num: summary.totalVideos, lbl: 'Videos found' },
    { num: summary.reachable, lbl: 'Reachable' },
    { num: `${(summary.elapsedMs / 1000).toFixed(1)}s`, lbl: 'Elapsed' },
  ];
  summaryEl.innerHTML = stats
    .map(
      (s) =>
        `<div class="stat"><div class="num">${escapeHtml(s.num)}</div><div class="lbl">${escapeHtml(
          s.lbl,
        )}</div></div>`,
    )
    .join('');
}

// --- processing ---
async function mapWithConcurrency(items, limit, worker, onProgress) {
  const results = new Array(items.length);
  let cursor = 0;
  let done = 0;
  const runners = new Array(Math.min(limit, items.length)).fill(null).map(async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
      done += 1;
      if (onProgress) onProgress(done, items.length);
    }
  });
  await Promise.all(runners);
  return results;
}

function currentDepthBytes() {
  return Number(depthSelect ? depthSelect.value : 1000000) || 0; // 0 => Full (no cap)
}

function currentWorkerUrl() {
  return validWorkerUrl(workerInput ? workerInput.value : '');
}

async function processOne({ slug, url }, proxyKey) {
  const bytes = currentDepthBytes();
  const workerBase = currentWorkerUrl();

  // Fast path: a configured Worker scans server-side and returns counts directly.
  if (workerBase) {
    const w = await fetchViaWorker(workerBase, url, bytes);
    return {
      slug,
      url,
      status: w.status,
      reachable: w.reachable,
      error: w.reachable ? null : w.error,
      hasVideo: w.hasVideo,
      videoCount: w.videoCount,
      breakdown: w.breakdown,
      elapsedMs: Math.round(w.elapsedMs),
    };
  }

  // Default path: fetch source via CORS proxy, detect in the browser.
  const page = await fetchViaProxy(url, proxyKey, { maxBytes: bytes > 0 ? bytes : Infinity });
  let detection = { count: 0, hasVideo: false, breakdown: null };
  if (page.html) {
    try {
      detection = detectVideos(page.html);
    } catch {
      /* keep zero detection on parse failure */
    }
  }
  return {
    slug,
    url,
    status: page.status,
    reachable: page.reachable,
    error: page.reachable ? null : page.error,
    hasVideo: detection.hasVideo,
    videoCount: detection.count,
    breakdown: detection.breakdown,
    elapsedMs: Math.round(page.elapsedMs),
  };
}

async function runBatch(targets, proxyKey, label) {
  if (running) return;
  running = true;
  submitBtn.disabled = true;
  resultsSection.hidden = true;
  const startedAt = performance.now();

  try {
    setStatus(`${label} — 0 / ${targets.length}…`, 'working');
    const results = await mapWithConcurrency(
      targets,
      CONCURRENCY,
      (t) => processOne(t, proxyKey),
      (done, total) => setStatus(`${label} — ${done} / ${total}…`, 'working'),
    );

    allResults = results;
    renderSummary({
      processed: results.length,
      withVideo: results.filter((r) => r.hasVideo).length,
      totalVideos: results.reduce((s, r) => s + r.videoCount, 0),
      reachable: results.filter((r) => r.reachable).length,
      elapsedMs: performance.now() - startedAt,
    });
    renderRows();
    setStatus('');
    resultsSection.hidden = false;
    resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    setStatus(err.message || 'Something went wrong.', 'error');
  } finally {
    running = false;
    submitBtn.disabled = false;
  }
}

// --- events ---
baseInput.addEventListener('input', () => {
  const value = baseInput.value.trim() || 'example.com';
  hostPreview.textContent = value.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
});

batchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const count = Number(countInput.value);
  if (!Number.isInteger(count) || count < 1) {
    setStatus('Count must be a whole number of at least 1.', 'error');
    return;
  }
  if (count > MAX_URLS) {
    setStatus(`Count may not exceed ${MAX_URLS}.`, 'error');
    return;
  }
  let targets;
  try {
    targets = generateUrls(baseInput.value.trim(), count);
  } catch (err) {
    setStatus(err.message, 'error');
    return;
  }
  runBatch(targets, proxySelect.value, `Checking ${count} generated URL${count === 1 ? '' : 's'}`);
});

singleForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const target = urlToTarget(singleUrl.value);
  if (!target) {
    setStatus('Enter a valid http(s) URL.', 'error');
    return;
  }
  runBatch([target], proxySelect.value, 'Testing 1 URL');
});

listForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const targets = parseUrlList(urlListInput.value);
  if (!targets.length) {
    setStatus('No valid URLs found — paste full URLs, one per line.', 'error');
    return;
  }
  if (targets.length > MAX_URLS) {
    targets.length = MAX_URLS; // bound the batch
  }
  runBatch(targets, proxySelect.value, `Checking ${targets.length} pasted URL${targets.length === 1 ? '' : 's'}`);
});

exampleBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    singleUrl.value = btn.dataset.url;
    singleForm.requestSubmit();
  });
});

filterText.addEventListener('input', renderRows);
sortBy.addEventListener('change', renderRows);
chips.forEach((chip) => {
  chip.addEventListener('click', () => {
    chips.forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    activeFilter = chip.dataset.filter;
    renderRows();
  });
});

// Remember the Worker URL between visits.
if (workerInput) {
  try {
    const saved = localStorage.getItem(WORKER_STORAGE_KEY);
    if (saved) workerInput.value = saved;
  } catch {
    /* localStorage may be unavailable */
  }
  const persist = () => {
    try {
      const v = validWorkerUrl(workerInput.value);
      if (v) localStorage.setItem(WORKER_STORAGE_KEY, v);
      else localStorage.removeItem(WORKER_STORAGE_KEY);
    } catch {
      /* ignore */
    }
  };
  workerInput.addEventListener('change', persist);
  workerInput.addEventListener('blur', persist);
}

// Expose proxy labels for anyone inspecting the console.
if (typeof window !== 'undefined') window.__PROXIES__ = Object.keys(PROXIES);
