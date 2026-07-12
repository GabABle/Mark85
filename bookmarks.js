// Mark85 - full-page bookmarks view

const STORAGE_KEY = 'bookmarkData';
const EXPORT_FILENAME = 'bookmarks.json';

let data = { version: 1, bookmarks: [] };
let activeTag = null;

async function loadData() {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  if (result[STORAGE_KEY] && Array.isArray(result[STORAGE_KEY].bookmarks)) {
    data = result[STORAGE_KEY];
  }
}

async function saveData() {
  await chrome.storage.local.set({ [STORAGE_KEY]: data });
}

function escapeHtml(s) {
  const div = document.createElement('div');
  div.textContent = s ?? '';
  return div.innerHTML;
}

function formatDate(iso) {
  try {
    return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch { return ''; }
}

function matchesQuery(b, q) {
  if (activeTag && !(b.tags || []).includes(activeTag)) return false;
  if (!q) return true;
  if (q.startsWith('#')) {
    const tag = q.slice(1);
    return (b.tags || []).some(t => t.includes(tag));
  }
  const hay = [b.title, b.url, b.commentary, ...(b.tags || [])].join(' ').toLowerCase();
  return hay.includes(q);
}

function renderTagCloud() {
  const counts = {};
  for (const b of data.bookmarks) {
    for (const t of b.tags || []) counts[t] = (counts[t] || 0) + 1;
  }
  const tags = Object.keys(counts).sort();
  document.getElementById('tagCloud').innerHTML = tags.map(t =>
    `<span class="tag${t === activeTag ? ' active' : ''}" data-tag="${escapeHtml(t)}">${escapeHtml(t)} (${counts[t]})</span>`
  ).join('');
}

function renderList() {
  const q = document.getElementById('search').value.trim().toLowerCase();
  const list = document.getElementById('list');
  const items = data.bookmarks.filter(b => matchesQuery(b, q));

  if (items.length === 0) {
    list.innerHTML = `<div class="empty">${data.bookmarks.length === 0 ? 'No bookmarks yet. Use the Mark85 toolbar popup to save pages.' : 'No matches.'}</div>`;
  } else {
    list.innerHTML = items.map(b => `
      <div class="card">
        <div class="card-title"><a href="${escapeHtml(b.url)}" target="_blank" rel="noopener">${escapeHtml(b.title || b.url)}</a></div>
        <div class="card-url">${escapeHtml(b.url)}</div>
        ${b.commentary ? `<div class="card-commentary">${escapeHtml(b.commentary)}</div>` : ''}
        <div class="card-footer">
          <div class="card-tags">${(b.tags || []).map(t => `<span class="tag" data-tag="${escapeHtml(t)}">${escapeHtml(t)}</span>`).join('')}</div>
          <span class="card-date">${formatDate(b.createdAt)}</span>
        </div>
        <button class="delete-btn" data-id="${b.id}">Delete</button>
      </div>
    `).join('');
  }
  document.getElementById('count').textContent =
    `${items.length} shown / ${data.bookmarks.length} total`;
}

function renderAll() {
  renderTagCloud();
  renderList();
}

function exportBookmarks() {
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  chrome.downloads.download(
    { url, filename: EXPORT_FILENAME, saveAs: true },
    () => setTimeout(() => URL.revokeObjectURL(url), 5000)
  );
}

function importBookmarks(file) {
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const parsed = JSON.parse(reader.result);
      let bookmarks;
      if (Array.isArray(parsed)) bookmarks = parsed;
      else if (parsed && Array.isArray(parsed.bookmarks)) bookmarks = parsed.bookmarks;
      else throw new Error('Unrecognized format');
      bookmarks = bookmarks
        .filter(b => b && typeof b.url === 'string' && b.url)
        .map(b => ({
          id: typeof b.id === 'string' ? b.id : crypto.randomUUID(),
          url: b.url,
          title: typeof b.title === 'string' ? b.title : b.url,
          commentary: typeof b.commentary === 'string' ? b.commentary : '',
          tags: Array.isArray(b.tags) ? b.tags.map(String) : [],
          createdAt: typeof b.createdAt === 'string' ? b.createdAt : new Date().toISOString()
        }));
      data = { version: 1, bookmarks };
      await saveData();
      activeTag = null;
      renderAll();
    } catch {
      alert('Import failed: not a valid bookmark JSON file.');
    }
  };
  reader.readAsText(file);
}

document.addEventListener('DOMContentLoaded', async () => {
  await loadData();
  renderAll();

  document.getElementById('search').addEventListener('input', renderList);
  document.getElementById('exportBtn').addEventListener('click', exportBookmarks);
  document.getElementById('importBtn').addEventListener('click', () => {
    if (data.bookmarks.length === 0 ||
        confirm('Importing will REPLACE all current bookmarks. Continue?')) {
      document.getElementById('importFile').click();
    }
  });
  document.getElementById('importFile').addEventListener('change', e => {
    if (e.target.files[0]) importBookmarks(e.target.files[0]);
    e.target.value = '';
  });

  document.body.addEventListener('click', async e => {
    if (e.target.classList.contains('delete-btn')) {
      data.bookmarks = data.bookmarks.filter(b => b.id !== e.target.dataset.id);
      await saveData();
      renderAll();
    } else if (e.target.classList.contains('tag')) {
      const t = e.target.dataset.tag;
      activeTag = activeTag === t ? null : t;
      renderAll();
    }
  });

  // live-update if bookmarks change in the popup while this tab is open
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[STORAGE_KEY]) {
      data = changes[STORAGE_KEY].newValue || { version: 1, bookmarks: [] };
      renderAll();
    }
  });
});
