const addressLabel = document.getElementById('addressLabel');
const addressText = document.getElementById('addressText');
const switchAddressBtn = document.getElementById('switchAddressBtn');
const copyAddressBtn = document.getElementById('copyAddressBtn');
const copyCodeBtn = document.getElementById('copyCodeBtn');
const otpDigits = document.getElementById('otpDigits');
const folderPath = document.getElementById('folderPath');
const settingsFolderPath = document.getElementById('settingsFolderPath');
const fileCount = document.getElementById('fileCount');
const totalSize = document.getElementById('totalSize');
const lastBackup = document.getElementById('lastBackup');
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

const driveSearch = document.getElementById('driveSearch');
const driveDevices = document.getElementById('driveDevices');
const driveCats = document.getElementById('driveCats');
const driveSummary = document.getElementById('driveSummary');
const driveList = document.getElementById('driveList');
const driveEmpty = document.getElementById('driveEmpty');
const drivePreviewEl = document.getElementById('drivePreview');
const drivePreviewMedia = document.getElementById('drivePreviewMedia');
const drivePreviewName = document.getElementById('drivePreviewName');
const drivePreviewMeta = document.getElementById('drivePreviewMeta');
const drivePreviewCounter = document.getElementById('drivePreviewCounter');
const drivePreviewPrevBtn = document.getElementById('drivePreviewPrevBtn');
const drivePreviewNextBtn = document.getElementById('drivePreviewNextBtn');
const drivePreviewCloseBtn = document.getElementById('drivePreviewCloseBtn');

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
let currentDriveFiles = [];
let currentPreviewIndex = 0;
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

const DRIVE_IMG_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.avif']);
const DRIVE_VIDEO_EXTS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v', '.3gp']);
const DRIVE_AUDIO_EXTS = new Set(['.mp3', '.wav', '.m4a', '.ogg', '.flac', '.aac']);

function driveFileExt(name) {
  const s = String(name || '');
  const i = s.lastIndexOf('.');
  return i >= 0 ? s.slice(i).toLowerCase() : '';
}

function driveFileKind(file) {
  const ext = driveFileExt(file?.name || file?.path);
  if (DRIVE_IMG_EXTS.has(ext)) return 'image';
  if (DRIVE_VIDEO_EXTS.has(ext)) return 'video';
  if (DRIVE_AUDIO_EXTS.has(ext)) return 'audio';
  if (ext === '.pdf') return 'pdf';
  if (['.zip', '.apk', '.rar', '.7z'].includes(ext) || file?.category === 'archive') return 'archive';
  if (file?.category === 'photo' || file?.category === 'screenshot' || file?.category === 'whatsapp') return 'image';
  return 'file';
}

function driveSvgIcon(kind) {
  const paths = {
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
    video: '<path d="m22 8-6 4 6 4V8Z"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
    audio: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    pdf: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M9 15h6"/>',
    archive: '<path d="M21 8v13H3V8"/><path d="M1 3h22v5H1z"/><path d="M10 12h4"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z"/><circle cx="12" cy="12" r="3"/>',
    folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
    play: '<path d="M8 5v14l11-7z"/>',
  };
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.innerHTML = paths[kind] || paths.file;
  return svg;
}

function driveThumbEl(file) {
  const kind = driveFileKind(file);
  const box = document.createElement('div');
  box.className = 'drive-thumb';
  const fallback = () => {
    box.textContent = '';
    box.appendChild(driveSvgIcon(kind));
  };
  if (kind === 'image' && file.url) {
    const img = document.createElement('img');
    img.src = file.url;
    img.alt = file.name || '';
    img.addEventListener('error', fallback);
    box.appendChild(img);
  } else if (kind === 'video') {
    fallback();
    window.desktop
      .videoThumb(file.path)
      .then((res) => {
        if (res?.ok && res.url) {
          box.textContent = '';
          const img = document.createElement('img');
          img.src = res.url;
          img.alt = file.name || '';
          img.addEventListener('error', fallback);
          box.appendChild(img);
        }
      })
      .catch(() => {});
  } else if (kind === 'pdf') {
    fallback();
    renderPdfThumb(file, box).catch(() => {});
  } else {
    fallback();
  }
  return box;
}

const pdfDocCache = new Map();

async function loadPdfDoc(file) {
  const key = file.path;
  if (pdfDocCache.has(key)) return pdfDocCache.get(key);
  if (window.pdfjsLib && !window.__pdfWorkerSet) {
    try {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'node_modules/pdfjs-dist/build/pdf.worker.min.js';
    } catch {}
    window.__pdfWorkerSet = true;
  }
  if (!window.pdfjsLib) throw new Error('PDF renderer not available');
  const promise = (async () => {
    const res = await window.desktop.readFileBytes(file.path);
    if (!res?.ok) throw new Error(res?.error || 'Could not read PDF');
    return window.pdfjsLib.getDocument({ data: res.data }).promise;
  })();
  pdfDocCache.set(key, promise);
  while (pdfDocCache.size > 6) {
    const oldest = pdfDocCache.keys().next().value;
    if (oldest === key) break;
    const old = pdfDocCache.get(oldest);
    pdfDocCache.delete(oldest);
    try {
      (await old)?.destroy?.();
    } catch {}
  }
  return promise;
}

async function renderPdfThumb(file, box) {
  const doc = await loadPdfDoc(file);
  const page = await doc.getPage(1);
  const viewport = page.getViewport({ scale: 2 });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
  const out = document.createElement('canvas');
  out.width = 426;
  out.height = Math.max(1, Math.round(viewport.height * (426 / viewport.width)));
  out.getContext('2d').drawImage(canvas, 0, 0, out.width, out.height);
  const img = document.createElement('img');
  img.src = out.toDataURL('image/jpeg', 0.82);
  img.alt = file.name || '';
  box.textContent = '';
  box.appendChild(img);
}

async function renderPdfPopup(file, media) {
  media.innerHTML = '';
  const hint = document.createElement('p');
  hint.className = 'muted';
  hint.textContent = 'Loading PDF...';
  media.appendChild(hint);
  try {
    const doc = await loadPdfDoc(file);
    if (currentDriveFiles[currentPreviewIndex] !== file) return;
    let pageNum = 1;
    const wrap = document.createElement('div');
    wrap.className = 'drive-pdf-wrap';
    const bar = document.createElement('div');
    bar.className = 'drive-pdf-bar';
    const prev = document.createElement('button');
    prev.type = 'button';
    prev.className = 'btn small';
    prev.textContent = '‹ Page';
    const label = document.createElement('span');
    label.className = 'muted';
    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'btn small';
    next.textContent = 'Page ›';
    bar.appendChild(prev);
    bar.appendChild(label);
    bar.appendChild(next);
    const scroller = document.createElement('div');
    scroller.className = 'drive-pdf-scroll';
    wrap.appendChild(bar);
    wrap.appendChild(scroller);
    media.innerHTML = '';
    media.appendChild(wrap);
    const draw = async () => {
      const page = await doc.getPage(pageNum);
      if (currentDriveFiles[currentPreviewIndex] !== file) return;
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      if (currentDriveFiles[currentPreviewIndex] !== file) return;
      scroller.innerHTML = '';
      scroller.appendChild(canvas);
      label.textContent = `Page ${pageNum} / ${doc.numPages}`;
      prev.disabled = pageNum <= 1;
      next.disabled = pageNum >= doc.numPages;
    };
    prev.addEventListener('click', () => {
      if (pageNum > 1) {
        pageNum--;
        draw().catch(() => {});
      }
    });
    next.addEventListener('click', () => {
      if (pageNum < doc.numPages) {
        pageNum++;
        draw().catch(() => {});
      }
    });
    await draw();
  } catch {
    if (currentDriveFiles[currentPreviewIndex] !== file) return;
    media.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'drive-preview-audio';
    wrap.appendChild(driveSvgIcon('pdf'));
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = 'No preview for this file type here. Use the folder icon on the card to open it.';
    wrap.appendChild(p);
    media.appendChild(wrap);
  }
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
  currentDriveFiles = files;
  if (files.length === 0) {
    driveSummary.textContent = '0 files';
  } else {
    driveSummary.textContent = `Showing ${files.length} of ${res?.total || 0} backed-up files`;
  }
  driveList.textContent = '';
  driveEmpty.classList.toggle('hidden', files.length > 0);
  if (!drivePreviewEl.classList.contains('hidden')) {
    if (currentPreviewIndex >= files.length) closeDrivePreview();
    else renderDrivePreview();
  }
  files.forEach((file, idx) => {
    const card = document.createElement('div');
    card.className = 'drive-card';
    card.tabIndex = 0;
    card.title = file.name || '';

    const actions = document.createElement('div');
    actions.className = 'drive-card-actions';
    const previewBtn = document.createElement('button');
    previewBtn.type = 'button';
    previewBtn.className = 'drive-icon-btn';
    previewBtn.title = 'Preview';
    previewBtn.setAttribute('aria-label', `Preview ${file.name || 'file'}`);
    previewBtn.appendChild(driveSvgIcon('eye'));
    previewBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openDrivePreview(idx);
    });
    const folderBtn = document.createElement('button');
    folderBtn.type = 'button';
    folderBtn.className = 'drive-icon-btn';
    folderBtn.title = 'Show in folder';
    folderBtn.setAttribute('aria-label', `Show ${file.name || 'file'} in folder`);
    folderBtn.appendChild(driveSvgIcon('folder'));
    folderBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const r = await window.desktop.showInFolder(file.path);
      if (r && !r.ok) showToast(r.error || 'Could not open folder');
    });
    let playBtn = null;
    if (driveFileKind(file) === 'video') {
      playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'drive-icon-btn';
      playBtn.title = 'Play';
      playBtn.setAttribute('aria-label', `Play ${file.name || 'file'}`);
      playBtn.appendChild(driveSvgIcon('play'));
      playBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openDrivePreview(idx);
      });
    }
    actions.appendChild(previewBtn);
    actions.appendChild(folderBtn);
    if (playBtn) actions.appendChild(playBtn);

    const name = document.createElement('div');
    name.className = 'drive-name';
    name.textContent = file.name || 'file';
    name.title = file.name || '';
    const meta = document.createElement('div');
    meta.className = 'drive-meta';
    meta.textContent = `${file.device || 'Phone'} / ${file.sub || file.category || 'other'} · ${formatSize(file.size)}`;
    meta.title = `${file.path || ''} · ${formatDate(file.savedAt)}`;

    card.appendChild(actions);
    card.appendChild(driveThumbEl(file));
    card.appendChild(name);
    card.appendChild(meta);
    card.addEventListener('click', () => openDrivePreview(idx));
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openDrivePreview(idx);
      }
    });
    driveList.appendChild(card);
  });
}

function openDrivePreview(idx) {
  if (!currentDriveFiles.length) return;
  currentPreviewIndex = Math.max(0, Math.min(Number(idx) || 0, currentDriveFiles.length - 1));
  drivePreviewEl.classList.remove('hidden');
  renderDrivePreview();
  drivePreviewCloseBtn?.focus();
}

function closeDrivePreview() {
  drivePreviewEl.classList.add('hidden');
  drivePreviewMedia.innerHTML = '';
}

function stepDrivePreview(delta) {
  const next = currentPreviewIndex + delta;
  if (next < 0 || next >= currentDriveFiles.length) return;
  currentPreviewIndex = next;
  renderDrivePreview();
}

function renderDrivePreview() {
  const file = currentDriveFiles[currentPreviewIndex];
  if (!file) return;
  const kind = driveFileKind(file);
  drivePreviewName.textContent = file.name || 'file';
  drivePreviewName.title = file.name || '';
  const metaText = `${file.device || 'Phone'} / ${file.path || file.category || 'other'} · ${formatSize(file.size)} · ${formatDate(file.savedAt)}`;
  drivePreviewMeta.textContent = metaText;
  drivePreviewMeta.title = metaText;
  drivePreviewCounter.textContent = `${currentPreviewIndex + 1} / ${currentDriveFiles.length}`;
  drivePreviewPrevBtn.disabled = currentPreviewIndex <= 0;
  drivePreviewNextBtn.disabled = currentPreviewIndex >= currentDriveFiles.length - 1;

  const media = drivePreviewMedia;
  media.innerHTML = '';
  if (kind === 'image' && file.url) {
    const img = document.createElement('img');
    img.src = file.url;
    img.alt = file.name || '';
    media.appendChild(img);
  } else if (kind === 'video' && file.url) {
    const wrap = document.createElement('div');
    wrap.className = 'drive-preview-video';
    const v = document.createElement('video');
    v.src = file.url;
    v.controls = true;
    v.playsInline = true;
    const conv = document.createElement('div');
    conv.className = 'drive-preview-audio hidden';
    conv.appendChild(driveSvgIcon('video'));
    const convLabel = document.createElement('p');
    convLabel.className = 'muted';
    convLabel.textContent = 'Converting video for preview... 0%';
    conv.appendChild(convLabel);
    const bar = document.createElement('div');
    bar.className = 'transcode-bar';
    const fill = document.createElement('div');
    fill.className = 'transcode-bar-fill';
    bar.appendChild(fill);
    conv.appendChild(bar);
    const fallback = document.createElement('div');
    fallback.className = 'drive-preview-audio hidden';
    fallback.appendChild(driveSvgIcon('video'));
    const fh = document.createElement('p');
    fh.className = 'muted';
    fh.textContent = 'This video cannot be previewed here. Use the folder icon on the card to open it in your player.';
    fallback.appendChild(fh);
    wrap.appendChild(v);
    wrap.appendChild(conv);
    wrap.appendChild(fallback);
    media.appendChild(wrap);
    let settled = false;
    const startTranscode = async () => {
      if (settled) return;
      settled = 'transcoding';
      v.classList.add('hidden');
      conv.classList.remove('hidden');
      const off = window.desktop.onTranscodeProgress?.((p) => {
        if (p && p.relPath === file.path) {
          const pct = Math.round(Number(p.percent) || 0);
          convLabel.textContent = `Converting video for preview... ${pct}%`;
          fill.style.width = pct + '%';
        }
      });
      const res = await window.desktop.transcodeVideo(file.path).catch(() => null);
      off?.();
      if (currentDriveFiles[currentPreviewIndex] !== file) return;
      if (res?.ok && res.url) {
        v.src = res.url;
        v.classList.remove('hidden');
        conv.classList.add('hidden');
        v.load();
      } else {
        conv.classList.add('hidden');
        fallback.classList.remove('hidden');
      }
    };
    v.addEventListener('loadedmetadata', () => {
      settled = true;
      try { v.play().catch(() => {}); } catch {}
    });
    v.addEventListener('error', () => {
      if (!settled) startTranscode();
    });
    setTimeout(() => {
      if (!settled && v.readyState === 0) startTranscode();
    }, 2500);
  } else if (kind === 'audio' && file.url) {
    const wrap = document.createElement('div');
    wrap.className = 'drive-preview-audio';
    wrap.appendChild(driveSvgIcon('audio'));
    const a = document.createElement('audio');
    a.src = file.url;
    a.controls = true;
    wrap.appendChild(a);
    media.appendChild(wrap);
  } else if (kind === 'pdf') {
    renderPdfPopup(file, media);
  } else {
    const wrap = document.createElement('div');
    wrap.className = 'drive-preview-audio';
    wrap.appendChild(driveSvgIcon(kind));
    const hint = document.createElement('p');
    hint.className = 'muted';
    hint.textContent = 'No preview for this file type here. Use the folder icon on the card to open it.';
    wrap.appendChild(hint);
    media.appendChild(wrap);
  }
}

drivePreviewCloseBtn?.addEventListener('click', closeDrivePreview);
drivePreviewEl?.addEventListener('click', (e) => {
  if (e.target === drivePreviewEl) closeDrivePreview();
});
drivePreviewPrevBtn?.addEventListener('click', () => stepDrivePreview(-1));
drivePreviewNextBtn?.addEventListener('click', () => stepDrivePreview(1));
document.addEventListener('keydown', (e) => {
  if (!drivePreviewEl || drivePreviewEl.classList.contains('hidden')) return;
  if (e.key === 'Escape') closeDrivePreview();
  else if (e.key === 'ArrowLeft') stepDrivePreview(-1);
  else if (e.key === 'ArrowRight') stepDrivePreview(1);
});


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
  renderDevices(currentState.pairedDevices || []);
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

// Folder icon / path: open the standard Windows folder dialog. (A custom
// in-app picker was tried and removed at the user's request - the native
// dialog is the familiar flow, and the icon now opens this chooser instead
// of opening the current folder in Explorer.)
async function chooseBackupFolder() {
  const res = await window.desktop.chooseFolder();
  if (res && res.canceled) {
    showToast('No folder selected');
    return;
  }
  if (!res || !res.ok) {
    showToast(res?.error || 'Could not change folder');
    return;
  }
  if (res.state) render(res.state);
  showToast('Backup folder changed');
}

document.getElementById('settingsOpenFolderIconBtn').addEventListener('click', chooseBackupFolder);
document.getElementById('openFolderIconBtn').addEventListener('click', chooseBackupFolder);
document.getElementById('folderPathBtn').addEventListener('click', chooseBackupFolder);
document.getElementById('settingsFolderPathBtn').addEventListener('click', chooseBackupFolder);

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
