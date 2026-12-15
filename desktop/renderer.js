const addressList = document.getElementById('addressList');
const pairCode = document.getElementById('pairCode');
const folderPath = document.getElementById('folderPath');
const fileCount = document.getElementById('fileCount');
const totalSize = document.getElementById('totalSize');
const lastBackup = document.getElementById('lastBackup');
const recentList = document.getElementById('recentList');
const recentEmpty = document.getElementById('recentEmpty');
const recentCount = document.getElementById('recentCount');
const statusPill = document.getElementById('statusPill');
const statusText = document.getElementById('statusText');
const hostName = document.getElementById('hostName');
const serverVersion = document.getElementById('serverVersion');

let currentState = null;
let toastTimer = null;

function formatSize(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDate(ms) {
  if (!ms) return 'Never';
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return 'Never';
  }
}

function showToast(text) {
  let el = document.querySelector('.toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
}

function renderAddresses(list) {
  addressList.textContent = '';
  if (!list || !list.length) {
    const item = document.createElement('div');
    item.className = 'address-item';
    const code = document.createElement('code');
    code.textContent = 'No Wi-Fi network found';
    item.appendChild(code);
    addressList.appendChild(item);
    return;
  }
  list.forEach((entry) => {
    const item = document.createElement('div');
    item.className = 'address-item';
    const wrap = document.createElement('div');
    const code = document.createElement('code');
    code.textContent = entry.url;
    const meta = document.createElement('div');
    meta.className = 'recent-meta';
    meta.textContent = entry.name || 'Network';
    wrap.appendChild(code);
    wrap.appendChild(meta);
    const copyBtn = document.createElement('button');
    copyBtn.className = 'btn';
    copyBtn.textContent = 'Copy';
    copyBtn.addEventListener('click', () => {
      window.desktop.copyText(entry.url);
      showToast('Address copied');
    });
    item.appendChild(wrap);
    item.appendChild(copyBtn);
    addressList.appendChild(item);
  });
}

function renderRecent(recent) {
  recentList.textContent = '';
  const list = Array.isArray(recent) ? recent : [];
  recentEmpty.style.display = list.length ? 'none' : 'block';
  recentCount.textContent = `${list.length} file${list.length === 1 ? '' : 's'}`;
  list.forEach((file) => {
    const item = document.createElement('div');
    item.className = 'recent-item';
    const wrap = document.createElement('div');
    const name = document.createElement('div');
    name.className = 'recent-name';
    name.textContent = file.name || 'file';
    const meta = document.createElement('div');
    meta.className = 'recent-meta';
    meta.textContent = `${file.category || 'other'} · ${file.device || 'Phone'} · ${formatDate(file.savedAt)}`;
    wrap.appendChild(name);
    wrap.appendChild(meta);
    const size = document.createElement('span');
    size.className = 'recent-size';
    size.textContent = formatSize(file.size);
    item.appendChild(wrap);
    item.appendChild(size);
    recentList.appendChild(item);
  });
}

function render(state) {
  currentState = state || {};
  const running = !!currentState.running;
  statusPill.classList.toggle('online', running);
  statusText.textContent = running ? `Running on port ${currentState.port}` : 'Server is not running';
  hostName.textContent = currentState.hostName || '';
  pairCode.textContent = currentState.pairCode || '------';
  folderPath.textContent = currentState.receiveDir || '-';
  serverVersion.textContent = currentState.version ? `Version ${currentState.version}` : '';
  renderAddresses(currentState.addresses || []);
  renderRecent(currentState.recent || []);

  const stats = currentState.stats || {};
  fileCount.textContent = String(stats.files || 0);
  totalSize.textContent = formatSize(stats.bytes || 0);
  lastBackup.textContent = stats.lastBackup ? formatDate(stats.lastBackup) : 'Never';
}

document.getElementById('openFolderBtn').addEventListener('click', async () => {
  const res = await window.desktop.openFolder();
  if (!res || !res.ok) showToast('Could not open folder');
});

document.getElementById('changeFolderBtn').addEventListener('click', async () => {
  const res = await window.desktop.chooseFolder();
  if (res && res.canceled) return;
  if (!res || !res.ok) {
    showToast(res?.error || 'Could not change folder');
    return;
  }
  if (res.state) render(res.state);
  showToast('Backup folder changed');
});

document.getElementById('copyBtn').addEventListener('click', () => {
  const state = currentState || {};
  const first = (state.addresses || [])[0]?.url || '';
  const text = `Address: ${first}\nPair code: ${state.pairCode || ''}`;
  window.desktop.copyText(text);
  showToast('Address and code copied');
});

window.desktop.getState().then(render);
window.desktop.onState(render);
