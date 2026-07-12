// JSON Bookmarks - popup logic
// Data model: { version: 1, bookmarks: [ { id, url, title, commentary, tags: [], createdAt } ] }

const STORAGE_KEY = 'bookmarkData';
const EXPORT_FILENAME = 'bookmarks.json';

let data = { version: 1, bookmarks: [] };
let currentTab = { title: '', url: '', favIconUrl: '' };

// ---------- storage ----------

async function loadData() {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  if (result[STORAGE_KEY] && Array.isArray(result[STORAGE_KEY].bookmarks)) {
    data = result[STORAGE_KEY];
  }
}

async function saveData() {
  await chrome.storage.local.set({ [STORAGE_KEY]: data });
}

// ---------- helpers ----------

function parseTags(raw) {
  return [...new Set(
    raw.split(',')
      .map(t => t.trim().toLowerCase())
      .filter(Boolean)
  )];
}

function setStatus(msg, ok = true) {
  const el = document.getElementById('status');
  el.textContent = msg;
  el.className = 'status ' + (ok ? 'ok' : 'err');
  if (msg) setTimeout(() => { el.textContent = ''; }, 3000);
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

// ---------- current page ----------

async function loadCurrentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;
  currentTab = { title: tab.title || '', url: tab.url || '', favIconUrl: tab.favIconUrl || '' };
  document.getElementById('pageTitle').textContent = currentTab.title || '(no title)';
  document.getElementById('pageUrl').textContent = currentTab.url;
  const fav = document.getElementById('favicon');
  if (currentTab.favIconUrl) { fav.src = currentTab.favIconUrl; fav.hidden = false; }

  // If this page is already bookmarked, prefill for editing
  const existing = data.bookmarks.find(b => b.url === currentTab.url);
  if (existing) {
    document.getElementById('commentary').value = existing.commentary || '';
    document.getElementById('tags').value = (existing.tags || []).join(', ');
    document.getElementById('saveBtn').textContent = 'Update bookmark';
  }
}

// ---------- save ----------

async function saveBookmark() {
  if (!currentTab.url || !/^https?:/i.test(currentTab.url)) {
    setStatus('This page cannot be bookmarked.', false);
    return;
  }
  const commentary = document.getElementById('commentary').value.trim();
  const tags = parseTags(document.getElementById('tags').value);

  const existing = data.bookmarks.find(b => b.url === currentTab.url);
  if (existing) {
    existing.title = currentTab.title;
    existing.commentary = commentary;
    existing.tags = tags;
    existing.updatedAt = new Date().toISOString();
    setStatus('Bookmark updated.');
  } else {
    data.bookmarks.unshift({
      id: crypto.randomUUID(),
      url: currentTab.url,
      title: currentTab.title,
      commentary,
      tags,
      createdAt: new Date().toISOString()
    });
    setStatus('Bookmark saved.');
  }
  await saveData();
  document.getElementById('saveBtn').textContent = 'Update bookmark';
  renderList();
}

// ---------- delete ----------

async function deleteBookmark(id) {
  data.bookmarks = data.bookmarks.filter(b => b.id !== id);
  await saveData();
  renderList();
  const existing = data.bookmarks.find(b => b.url === currentTab.url);
  if (!existing) document.getElementById('saveBtn').textContent = 'Save bookmark';
}

// ---------- render ----------

function matchesQuery(b, q) {
  if (!q) return true;
  if (q.startsWith('#')) {
    const tag = q.slice(1);
    return (b.tags || []).some(t => t.includes(tag));
  }
  const hay = [b.title, b.url, b.commentary, ...(b.tags || [])].join(' ').toLowerCase();
  return hay.includes(q);
}

function renderList() {
  const q = document.getElementById('search').value.trim().toLowerCase();
  const list = document.getElementById('list');
  const items = data.bookmarks.filter(b => matchesQuery(b, q));

  if (items.length === 0) {
    list.innerHTML = `<div class="empty">${data.bookmarks.length === 0 ? 'No bookmarks yet.' : 'No matches.'}</div>`;
  } else {
    list.innerHTML = items.map(b => `
      <div class="item" data-id="${b.id}">
        <div class="item-title"><a href="${escapeHtml(b.url)}" target="_blank" rel="noopener">${escapeHtml(b.title || b.url)}</a></div>
        <div class="item-url">${escapeHtml(b.url)}</div>
        ${b.commentary ? `<div class="item-commentary">${escapeHtml(b.commentary)}</div>` : ''}
        <div class="item-meta">
          <div class="item-tags">${(b.tags || []).map(t => `<span class="tag" data-tag="${escapeHtml(t)}">${escapeHtml(t)}</span>`).join('')}</div>
          <span class="item-date">${formatDate(b.createdAt)}</span>
        </div>
        <div class="item-actions"><button class="delete-btn" data-id="${b.id}">Delete</button></div>
      </div>
    `).join('');
  }
  document.getElementById('count').textContent =
    `${data.bookmarks.length} bookmark${data.bookmarks.length === 1 ? '' : 's'} total`;
}

// ---------- export / import ----------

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
      if (Array.isArray(parsed)) {
        bookmarks = parsed; // allow a bare array of bookmarks
      } else if (parsed && Array.isArray(parsed.bookmarks)) {
        bookmarks = parsed.bookmarks;
      } else {
        throw new Error('Unrecognized format');
      }
      // validate + normalize each entry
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
      // Import OVERWRITES the existing bookmark store
      data = { version: 1, bookmarks };
      await saveData();
      renderList();
      setStatus(`Imported ${bookmarks.length} bookmark${bookmarks.length === 1 ? '' : 's'} (existing bookmarks replaced).`);
    } catch (e) {
      setStatus('Import failed: not a valid bookmark JSON file.', false);
    }
  };
  reader.readAsText(file);
}

// ---------- events ----------

document.addEventListener('DOMContentLoaded', async () => {
  await loadData();
  await loadCurrentTab();
  renderList();

  document.getElementById('saveBtn').addEventListener('click', saveBookmark);
  document.getElementById('search').addEventListener('input', renderList);
  document.getElementById('exportBtn').addEventListener('click', exportBookmarks);
  document.getElementById('viewAllBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('bookmarks.html') });
  });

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

  // delegated clicks: delete buttons and tag filters
  document.getElementById('list').addEventListener('click', e => {
    if (e.target.classList.contains('delete-btn')) {
      deleteBookmark(e.target.dataset.id);
    } else if (e.target.classList.contains('tag')) {
      document.getElementById('search').value = '#' + e.target.dataset.tag;
      renderList();
    }
  });
});
