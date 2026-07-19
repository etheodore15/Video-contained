'use strict';

const form = document.getElementById('check-form');
const baseInput = document.getElementById('base');
const countInput = document.getElementById('count');
const submitBtn = document.getElementById('submit-btn');
const statusEl = document.getElementById('status');
const resultsSection = document.getElementById('results-section');
const summaryEl = document.getElementById('summary');
const bodyEl = document.getElementById('results-body');
const filterText = document.getElementById('filter-text');
const sortBy = document.getElementById('sort-by');
const chips = Array.from(document.querySelectorAll('.chip'));
const emptyFilter = document.getElementById('empty-filter');
const hostPreview = document.querySelector('.host-preview');

let allResults = [];
let activeFilter = 'all';

const VIA_LABELS = {
  videoTag: '<video>',
  iframe: 'iframe embed',
  openGraph: 'og:video',
  jsonLd: 'JSON-LD',
  embedObject: 'embed/object',
  directLink: 'video link',
};

baseInput.addEventListener('input', () => {
  const value = baseInput.value.trim() || 'example.com';
  hostPreview.textContent = value.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
});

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
  if (r.reachable) return `<span class="badge ok">HTTP ${r.status}</span>`;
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
  if (text && !(`${r.slug} ${r.url}`.toLowerCase().includes(text))) return false;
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
  const mode = sortBy.value;
  const copy = [...list];
  switch (mode) {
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
      break; // original order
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
            <a href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(
              r.url,
            )}</a>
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
    .map((s) => `<div class="stat"><div class="num">${escapeHtml(s.num)}</div><div class="lbl">${escapeHtml(s.lbl)}</div></div>`)
    .join('');
}

async function runCheck(base, count) {
  const res = await fetch('/api/check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ base, count }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Request failed (HTTP ${res.status})`);
  return data;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const base = baseInput.value.trim();
  const count = Number(countInput.value);
  if (!base) return;

  submitBtn.disabled = true;
  resultsSection.hidden = true;
  setStatus(`Generating and checking ${count} URL${count === 1 ? '' : 's'}…`, 'working');

  try {
    const data = await runCheck(base, count);
    allResults = data.results;
    renderSummary(data.summary);
    renderRows();
    setStatus('');
    resultsSection.hidden = false;
  } catch (err) {
    setStatus(err.message, 'error');
  } finally {
    submitBtn.disabled = false;
  }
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
