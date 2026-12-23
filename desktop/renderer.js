const addressLabel = document.getElementById('addressLabel');
const addressText = document.getElementById('addressText');
const switchAddressBtn = document.getElementById('switchAddressBtn');
const copyAddressBtn = document.getElementById('copyAddressBtn');
const copyCodeBtn = document.getElementById('copyCodeBtn');
const otpDigits = document.getElementById('otpDigits');
const folderPath = document.getElementById('folderPath');
const settingsFolderPath = document.getElementById('settingsFolderPath');
const folderPicker = document.getElementById('folderPicker');
const folderDrivesEl = document.getElementById('folderDrives');
const folderPickerPath = document.getElementById('folderPickerPath');
const folderPickerList = document.getElementById('folderPickerList');
const folderPickerError = document.getElementById('folderPickerError');
const folderPickerNewName = document.getElementById('folderPickerNewName');
const fileCount = document.getElementById('fileCount');
const totalSize = document.getElementById('totalSize');
const lastBackup = document.getElementById('lastBackup');
const recentList = document.getElementById('recentList');
const recentEmpty = document.getElementById('recentEmpty');
const recentCount = document.getElementById('recentCount');
const syncPill = document.getElementById('sync-pill');
const transferPill = document.getElementById('transferPill');
const transferText = document.getElementById('transferText');

const SYNC_LABELS = {
  live: 'Phone to PC sync status: Live',
  offline: 'Phone to PC sync status: Offline',
  syncing: 'Phone to PC sync status: Syncing',
};

function setSyncState(state, detail) {
  if (!syncPill || !SYNC_LABELS[state]) return;
  syncPill.dataset.state = state;
  syncPill.setAttribute('aria-label', SYNC_LABELS[state]);
  syncPill.title = detail ? `${SYNC_LABELS[state]} (${detail})` : SYNC_LABELS[state];
}
const hostName = document.getElementById('hostName');
const serverVersion = document.getElementById('serverVersion');
const qrImage = document.getElementById('qrImage');
const qrPlaceholder = document.getElementById('qrPlaceholder');
const devicesList = document.getElementById('devicesList');
const devicesEmpty = document.getElementById('devicesEmpty');
const devicesCount = document.getElementById('devicesCount');
const deviceFoldersList = document.getElementById('deviceFoldersList');
const deviceFoldersEmpty = document.getElementById('deviceFoldersEmpty');
const deviceFoldersCount = document.getElementById('deviceFoldersCount');

const driveSearch = document.getElementById('driveSearch');
const driveDevices = document.getElementById('driveDevices');
const driveCats = document.getElementById('driveCats');
const driveSummary = document.getElementById('driveSummary');
const driveList = document.getElementById('driveList');
const driveEmpty = document.getElementById('driveEmpty');

const diskFill = document.getElementById('diskFill');
const diskUsedText = document.getElementById('diskUsedText');
const diskFreeText = document.getElementById('diskFreeText');
const categoryBreakdown = document.getElementById('categoryBreakdown');
const autoStartToggle = document.getElementById('autoStartToggle');
const watermarkToggle = document.getElementById('watermarkToggle');
const updateStatusText = document.getElementById('updateStatusText');
const checkUpdatesBtn = document.getElementById('checkUpdatesBtn');

let currentState = null;
let driveCategory = 'all';
let driveDevice = '';
let addressIndex = 0;
let toastTimer = null;
let lastQrKey = '';
let lastDriveSig = '';
let checkButtonAction = 'check';
let latestBtnTimer = null;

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
  toastTimer = setTimeout(() => el.classList.remove('show'), 2000);
}

async function refreshQr(state) {
  const addrs = state?.addresses || [];
  const primary = addrs[addressIndex]?.url || addrs[0]?.url || state?.hostUrl || '';
  const key = `${primary}|${state?.pairCode || ''}`;
  if (key === lastQrKey) return;
  let res;
  try {
    res = await window.desktop.getQr(addressIndex);
  } catch {
    // Do not poison lastQrKey on failure: the next render retries the QR.
    lastQrKey = '';
    qrImage.classList.add('hidden');
    qrPlaceholder.classList.remove('hidden');
    qrPlaceholder.textContent = 'Connect to Wi-Fi for QR';
    return;
  }
  lastQrKey = key;
  if (res && res.ok && res.dataUrl) {
    qrImage.src = res.dataUrl;
    qrImage.classList.remove('hidden');
    qrPlaceholder.classList.add('hidden');
  } else {
    qrImage.classList.add('hidden');
    qrPlaceholder.classList.remove('hidden');
    qrPlaceholder.textContent = res?.error || 'Connect to Wi-Fi for QR';
  }
}

function flashCopied(btn) {
  if (!btn) return;
  btn.classList.add('copied');
  setTimeout(() => btn.classList.remove('copied'), 1200);
}

function renderAddresses(list) {
  const addrs = Array.isArray(list) ? list : [];
  if (!addrs.length) {
    addressLabel.textContent = 'Wi-Fi Address';
    addressText.textContent = 'No Wi-Fi network found';
    switchAddressBtn.classList.add('hidden');
    return;
  }
  if (addressIndex >= addrs.length) addressIndex = 0;
  const active = addrs[addressIndex];
  addressLabel.textContent = active.name ? `${active.name} Address` : 'Wi-Fi Address';
  addressText.textContent = active.url;
  switchAddressBtn.classList.toggle('hidden', addrs.length <= 1);
}

function renderPairCodeDigits(code) {
  const chars = String(code || '------').padEnd(6, '-').slice(0, 6).split('');
  const cells = otpDigits.querySelectorAll('.otp-cell');
  cells.forEach((cell, i) => {
    cell.textContent = chars[i] || '-';
  });
}

function renderDevices(devices) {
  devicesList.textContent = '';
  const list = Array.isArray(devices) ? devices : [];
  devicesEmpty.style.display = list.length ? 'none' : 'block';
  devicesCount.textContent = `${list.length} device${list.length === 1 ? '' : 's'}`;
  list.forEach((dev) => {
    const item = document.createElement('div');
    item.className = 'recent-item';
    const wrap = document.createElement('div');
    wrap.className = 'recent-main';
    const name = document.createElement('div');
    name.className = 'recent-name';
    name.textContent = dev.name || dev.id || 'Phone';
    const meta = document.createElement('div');
    meta.className = 'recent-meta';
    meta.textContent = `Last seen ${formatDate(dev.lastSeenAt || dev.createdAt)}`;
    wrap.appendChild(name);
    wrap.appendChild(meta);
    const btn = document.createElement('button');
    btn.className = 'btn small danger';
    btn.textContent = 'Revoke';
    btn.addEventListener('click', async () => {
      const res = await window.desktop.revokeDevice(dev.id);
      if (res && res.ok) {
        if (res.state) render(res.state);
        showToast('Device disconnected');
      } else {
        showToast(res?.error || 'Could not disconnect device');
      }
    });
    item.appendChild(wrap);
    item.appendChild(btn);
    devicesList.appendChild(item);
  });
}

function renderDeviceFolders(deviceStats) {
  deviceFoldersList.textContent = '';
  const entries = Object.entries(deviceStats || {});
  deviceFoldersEmpty.style.display = entries.length ? 'none' : 'block';
  deviceFoldersCount.textContent = `${entries.length} folder${entries.length === 1 ? '' : 's'}`;
  entries.forEach(([devName, info]) => {
    const card = document.createElement('div');
    card.className = 'breakdown-item device-folder-card';
    const label = document.createElement('span');
    label.className = 'label';
    label.textContent = devName;
    const val = document.createElement('strong');
    val.textContent = `${info.count} files · ${formatSize(info.bytes)}`;
    const meta = document.createElement('span');
    meta.className = 'device-folder-meta';
    meta.textContent = info.lastBackup ? `Last: ${formatDate(info.lastBackup)}` : '';
    const openBtn = document.createElement('button');
    openBtn.className = 'btn small';
    openBtn.textContent = 'Open folder';
    openBtn.addEventListener('click', async () => {
      const res = await window.desktop.openDeviceFolder(devName);
      if (!res?.ok) showToast(res?.error || 'Could not open device folder');
    });
    card.appendChild(label);
    card.appendChild(val);
    if (info.lastBackup) card.appendChild(meta);
    card.appendChild(openBtn);
    deviceFoldersList.appendChild(card);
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
    wrap.className = 'recent-main';
    const name = document.createElement('div');
    name.className = 'recent-name';
    name.textContent = file.name || 'file';
    if (file.device) {
      const badge = document.createElement('span');
      badge.className = 'device-badge';
      badge.textContent = file.device;
      name.appendChild(badge);
    }
    const meta = document.createElement('div');
    meta.className = 'recent-meta';
    meta.textContent = `${file.path || file.category || 'other'} · ${formatDate(file.savedAt)}`;
    wrap.appendChild(name);
    wrap.appendChild(meta);
    const right = document.createElement('div');
    right.className = 'recent-right';
    const size = document.createElement('span');
    size.className = 'recent-size';
    size.textContent = formatSize(file.size);
    const openBtn = document.createElement('button');
    openBtn.className = 'btn small';
    openBtn.textContent = 'Open';
    openBtn.addEventListener('click', async () => {
      const res = await window.desktop.openFile(file.path);
      if (res && !res.ok) showToast(res.error || 'Could not open file');
    });
    right.appendChild(size);
    right.appendChild(openBtn);
    item.appendChild(wrap);
    item.appendChild(right);
    recentList.appendChild(item);
  });
}

function renderStorage(state) {
  const disk = state.disk;
  if (disk && disk.totalBytes > 0) {
    const pct = Math.min(100, Math.round((disk.usedBytes / disk.totalBytes) * 100));
    diskFill.style.width = `${pct}%`;
    diskUsedText.textContent = `${formatSize(disk.usedBytes)} used (${pct}%)`;
    diskFreeText.textContent = `${formatSize(disk.freeBytes)} free of ${formatSize(disk.totalBytes)}`;
  } else {
    diskFill.style.width = '0%';
    diskUsedText.textContent = 'Disk stats unavailable';
    diskFreeText.textContent = '';
  }

  categoryBreakdown.textContent = '';
  const cats = state.stats?.categories || {};
  const entries = Object.entries(cats);
  if (!entries.length) {
    const note = document.createElement('span');
    note.className = 'muted';
    note.textContent = 'No backed-up categories yet.';
    categoryBreakdown.appendChild(note);
    return;
  }
  entries.forEach(([cat, info]) => {
    const card = document.createElement('div');
    card.className = 'breakdown-item';
    const label = document.createElement('span');
    label.className = 'label';
    label.textContent = cat;
    const val = document.createElement('strong');
    val.textContent = `${info.count} · ${formatSize(info.bytes)}`;
    card.appendChild(label);
    card.appendChild(val);
    categoryBreakdown.appendChild(card);
  });
}

function renderDriveDevicePills(devices) {
  driveDevices.textContent = '';
  const list = Array.isArray(devices) ? devices : [];
  if (list.length <= 1) {
    driveDevices.classList.add('hidden');
    if (driveDevice && !list.includes(driveDevice)) driveDevice = '';
    return;
  }
  driveDevices.classList.remove('hidden');
  const options = [{ id: '', label: 'All Phones' }, ...list.map((d) => ({ id: d, label: d }))];
  options.forEach((opt) => {
    const btn = document.createElement('button');
    btn.className = `cat-pill${driveDevice === opt.id ? ' active' : ''}`;
    btn.textContent = opt.label;
    btn.addEventListener('click', () => {
      driveDevice = opt.id;
      refreshDrive();
    });
    driveDevices.appendChild(btn);
  });
}

async function refreshDrive() {
  const res = await window.desktop.listFiles({
    q: driveSearch.value || '',
    category: driveCategory,
    device: driveDevice,
    limit: 200,
  });
  renderDriveDevicePills(res?.devices || []);
  const files = res?.files || [];
  if (files.length === 0) {
    driveSummary.textContent = '0 files';
  } else {
    driveSummary.textContent = `Showing ${files.length} of ${res?.total || 0} backed-up files`;
  }
  driveList.textContent = '';
  driveEmpty.classList.toggle('hidden', files.length > 0);
  files.forEach((file) => {
    const item = document.createElement('div');
    item.className = 'recent-item';
    const wrap = document.createElement('div');
    wrap.className = 'recent-main';
    const name = document.createElement('div');
    name.className = 'recent-name';
    name.textContent = file.name || 'file';
    if (file.device) {
      const badge = document.createElement('span');
      badge.className = 'device-badge';
      badge.textContent = file.device;
      name.appendChild(badge);
    }
    const meta = document.createElement('div');
    meta.className = 'recent-meta';
    meta.textContent = `${file.device || 'Phone'} / ${file.sub || file.category} · ${formatDate(file.savedAt)}`;
    wrap.appendChild(name);
    wrap.appendChild(meta);

    const right = document.createElement('div');
    right.className = 'recent-right';
    const size = document.createElement('span');
    size.className = 'recent-size';
    size.textContent = formatSize(file.size);
    const openBtn = document.createElement('button');
    openBtn.className = 'btn small';
    openBtn.textContent = 'Open';
    openBtn.addEventListener('click', async () => {
      const res = await window.desktop.openFile(file.path);
      if (res && !res.ok) showToast(res.error || 'Could not open file');
    });
    const showBtn = document.createElement('button');
    showBtn.className = 'btn small';
    showBtn.textContent = 'Folder';
    showBtn.addEventListener('click', async () => {
      const res = await window.desktop.showInFolder(file.path);
      if (res && !res.ok) showToast(res.error || 'Could not open folder');
    });
    right.appendChild(size);
    right.appendChild(openBtn);
    right.appendChild(showBtn);

    item.appendChild(wrap);
    item.appendChild(right);
    driveList.appendChild(item);
  });
}

function setCheckUpdatesBtn(label, disabled, action) {
  if (!checkUpdatesBtn) return;
  if (label) checkUpdatesBtn.textContent = label;
  checkUpdatesBtn.disabled = !!disabled;
  checkButtonAction = action || 'check';
}

function renderUpdateStatus(status) {
  if (!status || !status.message) {
    updateStatusText.textContent = `Current version ${currentState?.version || '-'}`;
    if (checkButtonAction !== 'download' && checkButtonAction !== 'install') {
      setCheckUpdatesBtn('Check for Updates', false, 'check');
    }
    return;
  }
  updateStatusText.textContent = status.message;
  // The button itself is the update control: its label/disabled/action
  // always mirrors the updater state, so no manual release download is
  // ever needed.
  switch (status.status) {
    case 'checking':
      setCheckUpdatesBtn('Checking...', true, 'check');
      break;
    case 'available':
      setCheckUpdatesBtn(status.version ? `Download Update v${status.version}` : 'Download Update', false, 'download');
      break;
    case 'downloading':
      setCheckUpdatesBtn(`Downloading... ${Math.round(Number(status.percent) || 0)}%`, true, 'download');
      break;
    case 'downloaded':
    case 'ready':
      setCheckUpdatesBtn('Restart & Install Update', false, 'install');
      break;
    case 'installing':
      setCheckUpdatesBtn('Installing...', true, 'install');
      break;
    case 'latest':
      setCheckUpdatesBtn('Already Up to Date', true, 'check');
      if (!latestBtnTimer) {
        latestBtnTimer = setTimeout(() => {
          latestBtnTimer = null;
          if (checkButtonAction === 'check') setCheckUpdatesBtn('Check for Updates', false, 'check');
        }, 4000);
      }
      break;
    default:
      setCheckUpdatesBtn('Check for Updates', false, 'check');
      break;
  }
}

function render(state) {
  currentState = state || {};
  const running = !!currentState.running;
  const active = currentState.activeTransfers || [];
  const syncState = !running ? 'offline' : active.length > 0 ? 'syncing' : 'live';
  const syncDetail = !running
    ? 'Restart app to enable backup'
    : active.length > 0
      ? `Receiving ${active[0].name}`
      : `Port ${currentState.port}`;
  setSyncState(syncState, syncDetail);

  if (active.length > 0) {
    transferPill.classList.remove('hidden');
    transferText.textContent = `Receiving ${active[0].name} (${formatSize(active[0].bytes)})`;
  } else {
    transferPill.classList.add('hidden');
  }

  hostName.textContent = currentState.hostName || 'This PC';
  renderPairCodeDigits(currentState.pairCode);
  folderPath.textContent = currentState.receiveDir || '-';
  settingsFolderPath.textContent = currentState.receiveDir || '-';
  serverVersion.textContent = currentState.version ? `Version ${currentState.version}` : '';
  autoStartToggle.checked = !!currentState.autoStart;
  watermarkToggle.checked = !!currentState.watermarkEnabled;

  renderAddresses(currentState.addresses || []);
  renderDeviceFolders(currentState.stats?.devices || {});
  renderDevices(currentState.pairedDevices || []);
  renderRecent(currentState.recent || []);
  renderStorage(currentState);
  renderUpdateStatus(currentState.updateStatus);
  refreshQr(currentState);

  const stats = currentState.stats || {};
  fileCount.textContent = String(stats.files || 0);
  totalSize.textContent = formatSize(stats.bytes || 0);
  lastBackup.textContent = stats.lastBackup ? formatDate(stats.lastBackup) : 'Never';

  // Refresh the Drive tab when the library actually changes — including
  // same-count replacements (bytes/lastBackup move even when count does not).
  const driveSig = `${Number(stats.files) || 0}|${Number(stats.bytes) || 0}|${Number(stats.lastBackup) || 0}`;
  if (driveSig !== lastDriveSig) {
    lastDriveSig = driveSig;
    const drivePanel = document.getElementById('tab-drive');
    if (drivePanel && drivePanel.classList.contains('active')) {
      refreshDrive();
    }
  }
}

document.querySelectorAll('.tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    const panel = document.getElementById(`tab-${btn.dataset.tab}`);
    if (panel) panel.classList.add('active');
    if (btn.dataset.tab === 'drive') refreshDrive();
  });
});

driveCats.addEventListener('click', (e) => {
  const pill = e.target.closest('.cat-pill');
  if (!pill) return;
  driveCats.querySelectorAll('.cat-pill').forEach((p) => p.classList.remove('active'));
  pill.classList.add('active');
  driveCategory = pill.dataset.cat || 'all';
  refreshDrive();
});

driveSearch.addEventListener('input', () => refreshDrive());
document.getElementById('refreshDriveBtn').addEventListener('click', () => refreshDrive());

// In-app folder picker: the folder icon / path opens this picker instead
// of the native Windows dialog, whose Select button users could not find
// (and which could report canceled after a selection). Single-click
// selects, double-click opens, Select This Folder applies.
let pickerCurrentPath = '';
let pickerSelectedPath = '';

function showPickerError(msg) {
  if (!folderPickerError) return;
  folderPickerError.textContent = msg || '';
  folderPickerError.classList.toggle('hidden', !msg);
}

function renderPickerDir(res) {
  pickerCurrentPath = res.path;
  pickerSelectedPath = res.path;
  folderPickerPath.textContent = res.path;

  folderDrivesEl.innerHTML = '';
  for (const drive of res.drives || []) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'drive-chip' + (res.path.toLowerCase().startsWith(drive.path.toLowerCase()) ? ' active' : '');
    chip.textContent = drive.label;
    chip.addEventListener('click', () => loadPickerDir(drive.path));
    folderDrivesEl.appendChild(chip);
  }

  folderPickerList.innerHTML = '';
  if (res.parent) {
    const up = document.createElement('button');
    up.type = 'button';
    up.className = 'folder-item';
    up.textContent = '..  (Up one level)';
    up.addEventListener('click', () => loadPickerDir(res.parent));
    folderPickerList.appendChild(up);
  }
  if (!res.entries || !res.entries.length) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = 'No folders here. Press Select This Folder to use this folder, or create a new one below.';
    folderPickerList.appendChild(empty);
  }
  for (const entry of res.entries || []) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'folder-item';
    item.textContent = entry.name;
    item.addEventListener('click', () => {
      pickerSelectedPath = entry.path;
      folderPickerPath.textContent = entry.path;
      folderPickerList.querySelectorAll('.folder-item').forEach((n) => n.classList.remove('selected'));
      item.classList.add('selected');
      showPickerError('');
    });
    item.addEventListener('dblclick', () => loadPickerDir(entry.path));
    folderPickerList.appendChild(item);
  }
}

async function loadPickerDir(dirPath) {
  showPickerError('');
  const res = await window.desktop.listDir(dirPath || '');
  if (!res || !res.ok) {
    showPickerError(res?.error || 'Could not open this folder');
    return;
  }
  renderPickerDir(res);
}

async function openFolderPicker() {
  if (!folderPicker) return;
  folderPicker.classList.remove('hidden');
  showPickerError('');
  if (folderPickerNewName) folderPickerNewName.value = '';
  await loadPickerDir(currentState?.receiveDir || '');
}

function closeFolderPicker() {
  folderPicker?.classList.add('hidden');
}

async function confirmFolderPicker() {
  const res = await window.desktop.setFolderPath(pickerSelectedPath);
  if (!res || !res.ok) {
    showPickerError(res?.error || 'Could not change folder');
    return;
  }
  closeFolderPicker();
  if (res.state) render(res.state);
  showToast('Backup folder changed');
}

async function createFolderFromPicker() {
  const name = (folderPickerNewName?.value || '').trim();
  if (!name) {
    showPickerError('Enter a folder name first');
    return;
  }
  const res = await window.desktop.createFolder(pickerCurrentPath, name);
  if (!res || !res.ok) {
    showPickerError(res?.error || 'Folder could not be created');
    return;
  }
  if (folderPickerNewName) folderPickerNewName.value = '';
  await loadPickerDir(res.path);
}

document.getElementById('settingsOpenFolderIconBtn').addEventListener('click', openFolderPicker);
document.getElementById('openFolderIconBtn').addEventListener('click', openFolderPicker);
document.getElementById('folderPathBtn').addEventListener('click', openFolderPicker);
document.getElementById('settingsFolderPathBtn').addEventListener('click', openFolderPicker);
document.getElementById('folderPickerCloseBtn')?.addEventListener('click', closeFolderPicker);
document.getElementById('folderPickerCancelBtn')?.addEventListener('click', closeFolderPicker);
document.getElementById('folderPickerSelectBtn')?.addEventListener('click', confirmFolderPicker);
document.getElementById('folderPickerCreateBtn')?.addEventListener('click', createFolderFromPicker);
folderPickerNewName?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') createFolderFromPicker();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && folderPicker && !folderPicker.classList.contains('hidden')) closeFolderPicker();
});

switchAddressBtn.addEventListener('click', () => {
  const addrs = currentState?.addresses || [];
  if (addrs.length <= 1) return;
  addressIndex = (addressIndex + 1) % addrs.length;
  renderAddresses(addrs);
  refreshQr(currentState);
});

copyAddressBtn.addEventListener('click', () => {
  const url = addressText.textContent || '';
  if (!url || url.includes('Detecting') || url.includes('No Wi-Fi')) return;
  window.desktop.copyText(url);
  flashCopied(copyAddressBtn);
  showToast('Wi-Fi address copied');
});

copyCodeBtn.addEventListener('click', () => {
  const code = currentState?.pairCode || '';
  if (!code) return;
  window.desktop.copyText(code);
  flashCopied(copyCodeBtn);
  showToast('Pair code copied');
});

document.getElementById('regenCodeBtn').addEventListener('click', async () => {
  const res = await window.desktop.regenerateCode();
  if (res && res.ok) {
    if (res.state) render(res.state);
    showToast('New pair code generated');
  } else {
    showToast(res?.error || 'Could not generate a new pair code');
  }
});

autoStartToggle.addEventListener('change', async () => {
  const res = await window.desktop.setAutoStart(autoStartToggle.checked);
  if (res && res.ok) {
    if (res.state) render(res.state);
    showToast(autoStartToggle.checked ? 'Windows auto-start enabled' : 'Windows auto-start disabled');
  } else {
    if (res?.state) render(res.state);
    showToast(res?.error || 'Could not change auto-start setting');
  }
});

watermarkToggle.addEventListener('change', async () => {
  const res = await window.desktop.setWatermark(watermarkToggle.checked);
  if (res && res.ok) {
    if (res.state) render(res.state);
    showToast(watermarkToggle.checked ? 'PC watermark enabled' : 'PC watermark disabled (originals untouched)');
  } else {
    if (res?.state) render(res.state);
    showToast(res?.error || 'Could not change watermark setting');
  }
});

document.getElementById('firewallBtn').addEventListener('click', async () => {
  const res = await window.desktop.allowFirewall();
  showToast(res?.ok ? 'Windows Firewall rule added' : (res?.error || 'Could not update firewall'));
});

checkUpdatesBtn?.addEventListener('click', async () => {
  if (checkButtonAction === 'download') {
    setCheckUpdatesBtn('Downloading... 0%', true, 'download');
    const res = await window.desktop.downloadUpdate();
    if (res && !res.ok) {
      showToast(res.error || res.message || 'Update download failed');
      if (res) renderUpdateStatus(currentState?.updateStatus);
    }
    return;
  }
  if (checkButtonAction === 'install') {
    setCheckUpdatesBtn('Installing...', true, 'install');
    const res = await window.desktop.installUpdate();
    if (res && !res.ok) {
      showToast(res.error || res.message || 'Update could not be installed');
      setCheckUpdatesBtn('Restart & Install Update', false, 'install');
    }
    return;
  }
  setCheckUpdatesBtn('Checking...', true, 'check');
  const res = await window.desktop.checkUpdates();
  if (res && !res.ok) {
    showToast(res.error || res.message || 'Could not check for updates');
    setCheckUpdatesBtn('Check for Updates', false, 'check');
  }
  // available / latest / downloaded states arrive via renderUpdateStatus.
});

window.desktop.getState().then(render);
window.desktop.onState(render);
window.desktop.onUpdateStatus(renderUpdateStatus);
