const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { applyWatermark, WATERMARK_VERSION, isWatermarkable } = require('./watermark');
const defaultRouterPlus = require('./routerplus');
const { ROUTERPLUS_BILLING_URL } = defaultRouterPlus;

const APP_ID = 'pc-cloud-backup';
const INDEX_NAME = 'backup-index.json';
const RECENT_LIMIT = 100;
const AUTH_WINDOW_MS = 60 * 1000;
const MAX_AUTH_FAILURES = 5;

const VIRTUAL_ADAPTER_RE = /(vethernet|wsl|hyper-?v|docker|vmware|virtualbox|vbox|loopback|tailscale|zerotier|vpn|tap|tun|bluetooth|npcap|hamachi|radmin|utun|host-only|default switch)/i;
const WIFI_ADAPTER_RE = /(wi-?fi|wlan|wireless|wlp|wlx)/i;
const ETHERNET_ADAPTER_RE = /(ethernet|eth\d|en\d|lan|local area)/i;

const MIME_MAP = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  heic: 'image/heic',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  pdf: 'application/pdf',
  txt: 'text/plain; charset=utf-8',
  md: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  json: 'application/json; charset=utf-8',
  log: 'text/plain; charset=utf-8',
  xml: 'application/xml; charset=utf-8',
  html: 'text/html; charset=utf-8',
  zip: 'application/zip',
};

function mimeForName(name) {
  const ext = String(name || '').split('.').pop().toLowerCase();
  return MIME_MAP[ext] || 'application/octet-stream';
}

function isPrivateIPv4(address) {
  const parts = String(address || '').split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => Number.isNaN(part))) return false;
  if (parts[0] === 10) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  return false;
}

function addressRank(name, address) {
  let score = 0;
  if (!VIRTUAL_ADAPTER_RE.test(name)) score += 100;
  if (WIFI_ADAPTER_RE.test(name)) score += 30;
  else if (ETHERNET_ADAPTER_RE.test(name)) score += 20;
  if (isPrivateIPv4(address)) score += 40;
  if (/^169\.254\./.test(address)) score -= 200;
  return score;
}

function getLanAddresses(port) {
  const found = [];
  const nets = os.networkInterfaces();
  Object.keys(nets).forEach((name) => {
    (nets[name] || []).forEach((net) => {
      if (net && net.family === 'IPv4' && !net.internal) {
        found.push({ name, address: net.address, url: `http://${net.address}:${port}` });
      }
    });
  });
  found.sort((a, b) => addressRank(b.name, b.address) - addressRank(a.name, a.address));
  return found;
}

const WINDOWS_RESERVED_NAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  ...Array.from({ length: 9 }, (_, i) => `COM${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `LPT${i + 1}`),
]);

function guardReservedName(name) {
  const stem = String(name).split('.')[0].toUpperCase();
  return WINDOWS_RESERVED_NAMES.has(stem) ? `_${name}` : name;
}

function cleanSegmentText(value) {
  return String(value || '')
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '');
}

function sanitizeSegment(value, fallback) {
  const sliced = cleanSegmentText(value).slice(0, 90);
  const safe = sliced ? guardReservedName(sliced) : '';
  return safe || fallback;
}

// A device's on-disk folder is fixed at first pairing (from the stored
// device id / server name fields). Re-pairing or reconnecting with a
// different display name must never create a second folder for the same
// phone.
function canonicalDeviceFolder(device) {
  if (!device || typeof device !== 'object') return null;
  const fromId = sanitizeSegment(device.folder || device.folderName || '', '');
  if (fromId) return fromId;
  const fromIdField = sanitizeSegment(
    String(device.id || '').replace(/^dev-/i, ''),
    ''
  );
  if (fromIdField) return fromIdField;
  const fromName = sanitizeSegment(device.name || '', '');
  return fromName || null;
}

function sanitizeFileName(value) {
  const base = String(value || '').split(/[\\/]/).pop() || '';
  let safe = cleanSegmentText(base);
  if (!safe || safe === '.' || safe === '..') return 'file';
  if (safe.length > 90) {
    // Truncate the stem only, preserving a sane extension so MIME type and
    // watermark-by-extension keep working on long phone filenames.
    const dot = safe.lastIndexOf('.');
    const ext = dot > 0 && safe.length - dot <= 10 ? safe.slice(dot) : '';
    const stem = (ext ? safe.slice(0, safe.length - ext.length) : safe)
      .slice(0, 90 - ext.length)
      .replace(/[\uD800-\uDBFF]$/, '');
    safe = (stem + ext).replace(/[. ]+$/g, '') || 'file';
  }
  return guardReservedName(safe);
}

function splitNameExt(name) {
  const idx = name.lastIndexOf('.');
  if (idx <= 0) return { stem: name, ext: '' };
  return { stem: name.slice(0, idx), ext: name.slice(idx) };
}

function indexFileForRoot(metaDir, receiveDir) {
  const base = metaDir ? path.resolve(metaDir) : path.join(os.tmpdir(), 'pc-cloud-backup-meta');
  const key = crypto.createHash('sha256').update(path.resolve(receiveDir).toLowerCase()).digest('hex').slice(0, 16);
  return path.join(base, 'indexes', `backup-index-${key}.json`);
}

function readIndexData(target) {
  try {
    const parsed = JSON.parse(fs.readFileSync(target, 'utf8'));
    return {
      files: parsed && typeof parsed.files === 'object' && parsed.files ? parsed.files : {},
      recent: Array.isArray(parsed && parsed.recent) ? parsed.recent : [],
    };
  } catch {
    return null;
  }
}

// Normal app layout is <device>/<category>/<sub>/<name>. Files found at
// shallower depths (e.g. the user selects a PC folder that already contains
// flat files) must not promote a folder or file NAME into device/category —
// that made every such file its own "category" chip in Storage. Derive
// device/category/sub from path depth instead of blindly taking segments.
function indexEntryFromPath(entry) {
  const rel = String(entry?.path || entry?.name || '').split('/').filter(Boolean);
  const name = entry?.name || rel[rel.length - 1] || '';
  let device = entry?.device || 'Phone';
  let category = entry?.category || 'other';
  let sub = entry?.sub || 'Phone';
  if (rel.length >= 4) {
    device = rel[0];
    category = rel[1];
    sub = rel[2];
  } else if (rel.length === 3) {
    device = rel[0];
    category = rel[1];
    sub = 'Phone';
  } else if (rel.length === 2) {
    device = 'Phone';
    category = 'other';
    sub = rel[0];
  } else if (rel.length === 1) {
    device = 'Phone';
    category = 'other';
    sub = 'Phone';
  }
  if (!device || device === name) device = 'Phone';
  if (!category || category === name) category = 'other';
  return { ...entry, name, device, category, sub };
}

function sanitizeLoadedIndex(data) {
  if (!data || typeof data !== 'object') return { files: {}, recent: [] };
  const keep = (entry) => {
    const name = String(entry?.name || '');
    const p = String(entry?.path || '');
    if (!name || name.startsWith('.')) return false;
    if (p.split('/').some((seg) => seg.startsWith('.'))) return false;
    return true;
  };
  const files = {};
  for (const [key, entry] of Object.entries(data.files || {})) {
    if (!keep(entry)) continue;
    files[key] = indexEntryFromPath(entry);
  }
  const recent = (Array.isArray(data.recent) ? data.recent : []).filter(keep).map(indexEntryFromPath);
  return { files, recent };
}

function rebuildIndexFromDisk(receiveDir) {
  const files = {};
  const stack = [receiveDir];
  while (stack.length) {
    const current = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        // Hidden/trash folders (incl. .Trash at any depth) must never be
        // resurrected into the library by a disk rebuild.
        if (entry.name.startsWith('.')) continue;
        stack.push(full);
      } else if (entry.isFile()) {
        if (entry.name.startsWith('.') || entry.name === INDEX_NAME) continue;
        let stat;
        try {
          stat = fs.statSync(full);
        } catch {
          continue;
        }
        const rel = path.relative(receiveDir, full).split(path.sep).join('/');
        const parts = rel.split('/');
        const modified = Math.round(stat.mtimeMs) || 0;
        files[rel] = indexEntryFromPath({
          path: rel,
          name: parts[parts.length - 1],
          device: parts[0] || 'Phone',
          category: parts[1] || 'other',
          sub: parts[2] || 'Phone',
          size: stat.size,
          originalSize: stat.size,
          modified,
          savedAt: modified,
        });
      }
    }
  }
  const recent = Object.values(files).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0)).slice(0, RECENT_LIMIT);
  return { files, recent };
}

function loadIndex(receiveDir, metaDir) {
  const target = indexFileForRoot(metaDir, receiveDir);
  const main = readIndexData(target);
  if (main) return sanitizeLoadedIndex(main);
  // Main index missing/corrupt: fall back to the .bak copy refreshed on save.
  const backup = readIndexData(`${target}.bak`);
  if (backup) return sanitizeLoadedIndex(backup);
  // Migrate legacy backup-index.json out of the user's visible backup folder if present.
  const legacy = path.join(receiveDir, INDEX_NAME);
  const legacyData = readIndexData(legacy);
  if (legacyData) {
    const cleanedLegacy = sanitizeLoadedIndex(legacyData);
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, JSON.stringify(cleanedLegacy, null, 2), 'utf8');
      fs.rmSync(legacy, { force: true });
    } catch {
      // Migration write failing must not lose the data we just read.
    }
    return cleanedLegacy;
  }
  // Last resort: rebuild from the files actually on disk so a lost index
  // does not make an existing backup library invisible.
  try {
    const rebuilt = rebuildIndexFromDisk(receiveDir);
    if (Object.keys(rebuilt.files).length) return rebuilt;
  } catch {
    // fall through to empty index on a genuinely empty/unreadable folder
  }
  return { files: {}, recent: [] };
}

async function saveIndex(receiveDir, index, metaDir) {
  const target = indexFileForRoot(metaDir, receiveDir);
  await fs.promises.mkdir(path.dirname(target), { recursive: true });
  const tmp = `${target}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.promises.writeFile(tmp, JSON.stringify(index, null, 2), 'utf8');
  // Atomic replace: rename directly over the target (never a window with no
  // index at all), then refresh the .bak fallback used by loadIndex.
  await fs.promises.rename(tmp, target);
  try {
    await fs.promises.copyFile(target, `${target}.bak`);
  } catch {
    // backup copy is best-effort; the main index is already saved
  }
}

async function moveFile(src, dest) {
  // Windows rename can transiently fail with EBUSY/EPERM (antivirus scan or
  // a not-yet-closed handle on the just-written temp file, common when the
  // temp drive differs from the backup drive). Retry rename a few times,
  // then fall back to copy+remove, which is not blocked by the same locks.
  const RETRYABLE = new Set(['EBUSY', 'EPERM', 'EACCES', 'EXDEV']);
  let lastErr = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      await fs.promises.rename(src, dest);
      return;
    } catch (err) {
      lastErr = err;
      if (!RETRYABLE.has(err?.code)) throw err;
      if (err.code === 'EXDEV') break; // cross-device: straight to copy fallback
      await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
    }
  }
  let copyErr = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      await fs.promises.copyFile(src, dest);
      await fs.promises.rm(src, { force: true });
      return;
    } catch (err) {
      copyErr = err;
      await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
    }
  }
  throw copyErr || lastErr;
}

function json(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(text);
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function normalizeModifiedMs(ts) {
  const n = Number(ts) || 0;
  if (n <= 0) return 0;
  return n >= 1e9 && n < 1e11 ? Math.round(n * 1000) : Math.round(n);
}

function resolveSafePath(rootDir, relPath) {
  const raw = String(relPath || '');
  if (!raw || raw.includes('\0')) return null;
  const parts = raw.replace(/^[\\/]+/, '').split(/[\\/]+/).filter(Boolean);
  if (!parts.length) return null;
  const resolvedRoot = path.resolve(rootDir);
  const target = path.resolve(resolvedRoot, ...parts);
  const rel = path.relative(resolvedRoot, target);
  if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) return null;
  try {
    if (fs.existsSync(target)) {
      const realRoot = fs.realpathSync(resolvedRoot);
      const realTarget = fs.realpathSync(target);
      const realRel = path.relative(realRoot, realTarget);
      if (!realRel || realRel === '..' || realRel.startsWith('..' + path.sep) || path.isAbsolute(realRel)) return null;
    }
  } catch {
    return null;
  }
  return target;
}

async function readJsonBody(req, limitBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > limitBytes) {
        reject(new Error('Request body too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('error', reject);
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body.'));
      }
    });
  });
}

async function getDiskStats(targetDir) {
  try {
    if (typeof fs.promises.statfs === 'function') {
      const s = await fs.promises.statfs(targetDir);
      const bsize = Number(s.bsize) || 4096;
      const total = Number(s.blocks) * bsize;
      const free = Number(s.bavail ?? s.bfree) * bsize;
      return { totalBytes: total, freeBytes: free, usedBytes: Math.max(0, total - free) };
    }
  } catch {
    // ignore statfs failures
  }
  return null;
}

function createBackupServer({
  receiveDir,
  metaDir,
  port = 47800,
  pairCode,
  serverId,
  watermarkEnabled = false,
  pairedDevices = [],
  version = '0.1.0',
  onUpdate,
  onPairedDevicesChange,
  routerPlus = defaultRouterPlus,
  maxUploadBytes = 8 * 1024 * 1024 * 1024,
  aiCacheTtlMs = 5 * 60 * 1000,
  aiMinIntervalMs = 10000,
  host = '0.0.0.0',
} = {}) {
  if (!receiveDir) throw new Error('receiveDir is required');
  const uploadLimit = Number(maxUploadBytes) > 0 ? Math.floor(Number(maxUploadBytes)) : 8 * 1024 * 1024 * 1024;
  const FREE_SPACE_MARGIN_BYTES = 512 * 1024 * 1024;
  const aiCacheTtl = Number(aiCacheTtlMs) >= 0 ? Number(aiCacheTtlMs) : 5 * 60 * 1000;
  const aiMinInterval = Number(aiMinIntervalMs) >= 0 ? Number(aiMinIntervalMs) : 10000;
  let root = path.resolve(receiveDir);
  let server = null;
  let actualPort = port;
  let index = loadIndex(root, metaDir);
  let code = String(pairCode || crypto.randomInt(100000, 1000000));
  const id = String(serverId || crypto.randomUUID());
  let wmEnabled = !!watermarkEnabled;
  let devices = Array.isArray(pairedDevices)
    ? pairedDevices.map((d) => {
        const folder = canonicalDeviceFolder(d);
        return folder ? { ...d, folder } : { ...d };
      })
    : [];
  let diskStats = null;
  let statsCache = null;
  const activeTransfers = new Map();
  const authFailures = new Map();
  const hashIndex = new Map();
  const sourceKeyIndex = new Map();
  const nameSizeIndex = new Map();
  let writeChain = Promise.resolve();
  let lastNotifyAt = 0;
  let aiCache = null;
  let aiInFlight = null;
  let lastAiStartedAt = 0;

  function enqueueWrite(fn) {
    const next = writeChain.then(fn, fn);
    writeChain = next.catch(() => {});
    return next;
  }

  function diskPathForRel(relPath) {
    return resolveSafePath(root, relPath);
  }

  function rebuildIndexes() {
    hashIndex.clear();
    sourceKeyIndex.clear();
    nameSizeIndex.clear();
    Object.values(index.files || {}).forEach((entry) => {
      if (!entry || !entry.path) return;
      const dev = entry.device || 'Phone';
      if (entry.sha256) {
        const hk = `${dev}|${entry.sha256}`;
        // Keep every entry for a hash (e.g. one plain + one watermarked copy
        // of the same bytes) so dedupe can find a surviving copy and the
        // version that matches the current upload instead of pinning the
        // first entry forever.
        if (!hashIndex.has(hk)) hashIndex.set(hk, []);
        hashIndex.get(hk).push(entry);
      }
      if (entry.sourceKey) {
        const sk = `${dev}|${entry.sourceKey}`;
        if (!sourceKeyIndex.has(sk)) sourceKeyIndex.set(sk, entry);
      }
      const origSize = Number(entry.originalSize ?? entry.size) || 0;
      if (origSize > 0 && entry.name) {
        const nk = `${dev}|${entry.category || 'other'}|${String(entry.name).toLowerCase()}|${origSize}`;
        if (!nameSizeIndex.has(nk)) nameSizeIndex.set(nk, entry);
      }
    });
  }

  rebuildIndexes();

  function entryExistsOnDisk(entry) {
    if (!entry || !entry.path) return false;
    const p = diskPathForRel(entry.path);
    return !!(p && fs.existsSync(p));
  }

  function entryWatermarkVersion(entry) {
    if (!entry) return 0;
    if (entry.watermarkVersion != null) return Number(entry.watermarkVersion) || 0;
    return entry.watermarked ? WATERMARK_VERSION : 0;
  }

  function findDuplicateByHash(device, sha256, desiredVersion) {
    if (!sha256) return null;
    const entries = hashIndex.get(`${device}|${sha256}`) || [];
    const onDisk = entries.filter(entryExistsOnDisk);
    if (!onDisk.length) return null;
    if (desiredVersion != null) {
      const match = onDisk.find((entry) => entryWatermarkVersion(entry) === desiredVersion);
      if (match) return match;
    }
    return onDisk[0];
  }

  function clientIp(req) {
    return String(req.socket?.remoteAddress || 'unknown');
  }

  function isRateLimited(req) {
    const ip = clientIp(req);
    const entry = authFailures.get(ip);
    if (!entry) return false;
    if (Date.now() - entry.firstAt > AUTH_WINDOW_MS) {
      authFailures.delete(ip);
      return false;
    }
    return entry.count >= MAX_AUTH_FAILURES;
  }

  function recordAuthFailure(req) {
    const ip = clientIp(req);
    const now = Date.now();
    if (authFailures.size > 1000) {
      for (const [k, v] of authFailures.entries()) {
        if (now - v.firstAt > AUTH_WINDOW_MS) authFailures.delete(k);
      }
      if (authFailures.size > 1000) authFailures.clear();
    }
    const prev = authFailures.get(ip);
    if (!prev || now - prev.firstAt > AUTH_WINDOW_MS) {
      authFailures.set(ip, { count: 1, firstAt: now });
    } else {
      prev.count += 1;
    }
  }

  function clearAuthFailure(req) {
    authFailures.delete(clientIp(req));
  }

  function checkAuth(req, { allowPairCode = false } = {}) {
    if (isRateLimited(req)) return { ok: false, rateLimited: true };
    const headerCode = String(req.headers['x-pair-code'] || '').trim();
    // The pair code is a one-time pairing secret, not a permanent password:
    // only /api/pair may authenticate with it. Every other endpoint needs a
    // per-device token, so a leaked/old code alone grants nothing there.
    if (allowPairCode && headerCode && safeEqual(headerCode, code)) {
      clearAuthFailure(req);
      return { ok: true, via: 'code' };
    }
    const headerToken = String(req.headers['x-device-token'] || '').trim();
    if (headerToken) {
      const found = devices.find((d) => safeEqual(d.token, headerToken));
      if (found) {
        clearAuthFailure(req);
        const now = Date.now();
        if (now - (found.lastSeenAt || 0) > 60000) {
          found.lastSeenAt = now;
          if (typeof onPairedDevicesChange === 'function') onPairedDevicesChange(devices);
        }
        return { ok: true, via: 'token', device: found };
      }
    }
    recordAuthFailure(req);
    return { ok: false, rateLimited: false };
  }

  function requireAuth(req, res) {
    const auth = checkAuth(req);
    if (auth.ok) return auth;
    if (auth.rateLimited) {
      json(res, 429, { ok: false, error: 'Too many wrong attempts. Wait 60 seconds and try again.' });
      return null;
    }
    json(res, 401, { ok: false, error: 'Pair code or device token is invalid.' });
    return null;
  }

  function buildStats() {
    if (statsCache) return statsCache;
    const files = Object.values(index.files);
    const bytes = files.reduce((sum, file) => sum + (Number(file.size) || 0), 0);
    const categories = {};
    const deviceStats = {};
    files.forEach((file) => {
      const cat = file.category || 'other';
      if (!categories[cat]) categories[cat] = { count: 0, bytes: 0 };
      categories[cat].count += 1;
      categories[cat].bytes += Number(file.size) || 0;

      const dev = file.device || 'Phone';
      if (!deviceStats[dev]) deviceStats[dev] = { count: 0, bytes: 0, lastBackup: 0 };
      deviceStats[dev].count += 1;
      deviceStats[dev].bytes += Number(file.size) || 0;
      if ((Number(file.savedAt) || 0) > deviceStats[dev].lastBackup) {
        deviceStats[dev].lastBackup = Number(file.savedAt) || 0;
      }
    });
    statsCache = {
      files: files.length,
      bytes,
      lastBackup: index.recent[0]?.savedAt || 0,
      categories,
      devices: deviceStats,
    };
    return statsCache;
  }

  function hostUrl() {
    const host = os.hostname();
    return host ? `http://${host}.local:${actualPort}` : '';
  }

  function basePublicState() {
    return {
      app: APP_ID,
      serverId: id,
      running: !!(server && server.listening),
      version,
      port: actualPort,
      receiveDir: root,
      hostName: os.hostname(),
      hostUrl: hostUrl(),
      addresses: getLanAddresses(actualPort),
      watermarkEnabled: wmEnabled,
      disk: diskStats,
      activeTransfers: Array.from(activeTransfers.values()),
      stats: buildStats(),
      recent: index.recent.slice(0, 30),
    };
  }

  // Full state for local Electron UI via IPC (includes pairCode & paired devices list).
  function state() {
    return {
      ...basePublicState(),
      pairCode: code,
      pairedDevices: devices.map((d) => ({
        id: d.id,
        name: d.name,
        createdAt: d.createdAt,
        lastSeenAt: d.lastSeenAt,
      })),
    };
  }

  function notify(force = false) {
    const now = Date.now();
    if (!force && now - lastNotifyAt < 350) return;
    lastNotifyAt = now;
    if (typeof onUpdate === 'function') onUpdate(state());
  }

  async function refreshDiskStats() {
    diskStats = await getDiskStats(root);
    return diskStats;
  }

  function resolveDestination(device, category, sub, name, sourceKey) {
    const baseRel = [device, category, sub, name].join('/');
    const baseDest = path.join(root, ...baseRel.split('/'));
    const existing = index.files[baseRel];
    if (!fs.existsSync(baseDest)) {
      return { relPath: baseRel, dest: baseDest, finalName: name };
    }
    // Same source item updated in place: overwriting its own indexed file
    // is the intended re-pick/edit flow.
    if (existing && sourceKey && existing.sourceKey === sourceKey) {
      return { relPath: baseRel, dest: baseDest, finalName: name };
    }
    // Otherwise the destination is occupied by something else (an untracked
    // file placed by hand, a different source item, or unknown identity).
    // Never overwrite it silently: fall through to the (n) naming loop so
    // both files survive.
    const { stem, ext } = splitNameExt(name);
    for (let n = 2; n <= 999; n += 1) {
      const candidateName = `${stem} (${n})${ext}`;
      const candidateRel = [device, category, sub, candidateName].join('/');
      const candidateDest = path.join(root, ...candidateRel.split('/'));
      if (!fs.existsSync(candidateDest) && !index.files[candidateRel]) {
        return { relPath: candidateRel, dest: candidateDest, finalName: candidateName };
      }
    }
    const fallbackName = `${stem}-${Date.now()}${ext}`;
    const fallbackRel = [device, category, sub, fallbackName].join('/');
    return {
      relPath: fallbackRel,
      dest: path.join(root, ...fallbackRel.split('/')),
      finalName: fallbackName,
    };
  }

  function isSameEntry(entry, dest, item) {
    if (!entry || !dest || !fs.existsSync(dest)) return false;
    const itemSize = Number(item?.size) || 0;
    const entryOrigSize = Number(entry.originalSize ?? entry.size) || 0;
    if (itemSize > 0 && entryOrigSize > 0 && itemSize !== entryOrigSize) return false;
    // A different source item at the same path is not the same file, even if
    // name/size/modified happen to line up. (Stored keys are capped at 240.)
    const itemKey = item?.key ? String(item.key).slice(0, 240) : '';
    if (itemKey && entry.sourceKey && itemKey !== String(entry.sourceKey)) return false;
    const itemMod = normalizeModifiedMs(item?.modified);
    const entryMod = normalizeModifiedMs(entry.modified);
    // Missing modified on either side is NOT evidence of sameness: a changed
    // file with the same name/size would otherwise be silently skipped and
    // never backed up. The upload path still dedupes by sha256, so saying
    // "not existing" here only costs a re-check/upload, never a duplicate.
    if (!(itemMod > 0 && entryMod > 0)) return false;
    if (Math.abs(itemMod - entryMod) > 2000) return false;
    return true;
  }

  async function handlePair(req, res) {
    const auth = checkAuth(req, { allowPairCode: true });
    const headerCode = String(req.headers['x-pair-code'] || '').trim();
    if (auth.rateLimited) {
      json(res, 429, { ok: false, error: 'Too many wrong attempts. Wait 60 seconds and try again.' });
      return;
    }
    if (headerCode) {
      if (!safeEqual(headerCode, code)) {
        json(res, 401, { ok: false, error: 'Pair code is wrong.' });
        return;
      }
    } else if (!auth.ok) {
      json(res, 401, { ok: false, error: 'Pair code is wrong.' });
      return;
    }
    let body = {};
    try {
      body = await readJsonBody(req);
    } catch (err) {
      json(res, 400, { ok: false, error: err?.message || 'Invalid JSON.' });
      return;
    }

    const deviceId = sanitizeSegment(body.deviceId || body.deviceName || 'phone', 'phone');
    // Token-only re-pair must only ever return the authenticated device's own
    // token. Without this, any paired device could harvest another device's
    // token by pairing with its deviceId, surviving that device's revocation.
    if (!headerCode && auth.via === 'token' && auth.device && auth.device.id !== deviceId) {
      json(res, 403, { ok: false, error: 'This token belongs to a different device. Pair again with the pair code.' });
      return;
    }
    const deviceName = String(body.deviceName || 'Phone').trim().slice(0, 80) || 'Phone';
    const now = Date.now();
    let existing = devices.find((d) => d.id === deviceId);
    if (!existing) {
      existing = {
        id: deviceId,
        name: deviceName,
        folder: sanitizeSegment(deviceName, 'Phone'),
        token: crypto.randomBytes(24).toString('hex'),
        createdAt: now,
        lastSeenAt: now,
      };
      devices.push(existing);
    } else {
      // Display name may be re-sent on reconnect, but the on-disk folder is
      // fixed at first pairing. Never mint a second folder for this device.
      if (!existing.folder) existing.folder = canonicalDeviceFolder(existing);
      existing.name = deviceName;
      existing.lastSeenAt = now;
    }
    if (typeof onPairedDevicesChange === 'function') onPairedDevicesChange(devices);
    notify(true);

    json(res, 200, {
      ok: true,
      app: APP_ID,
      serverId: id,
      token: existing.token,
      version,
      hostName: os.hostname(),
      hostUrl: hostUrl(),
      port: actualPort,
      receiveDir: root,
      deviceName: existing.name,
      deviceFolder: existing.folder || canonicalDeviceFolder(existing) || sanitizeSegment(existing.name, 'Phone'),
      watermarkEnabled: wmEnabled,
    });
  }

  async function handleCheck(req, res) {
    const auth = requireAuth(req, res);
    if (!auth) return;
    let body = {};
    try {
      body = await readJsonBody(req, 4 * 1024 * 1024);
    } catch (err) {
      json(res, 400, { ok: false, error: err?.message || 'Invalid JSON.' });
      return;
    }

    const items = Array.isArray(body.items) ? body.items : [];
    const defaultDevice = sanitizeSegment(body.device, 'Phone');
    // Device binding: when the client supplies its deviceId, it must match
    // the token's device, and folders are derived from the token record
    // (not the client-supplied name). Requests without deviceId keep the
    // legacy name-based behaviour for older app versions.
    const claimedDeviceId = String(body.deviceId || '');
    if (auth.via === 'token' && auth.device && claimedDeviceId && claimedDeviceId !== auth.device.id) {
      json(res, 403, { ok: false, error: 'This token belongs to a different device.' });
      return;
    }
    const boundDevice =
      auth.via === 'token' && auth.device && claimedDeviceId
        ? canonicalDeviceFolder(auth.device) || sanitizeSegment(auth.device.name || defaultDevice, 'Phone')
        : null;
    const existing = {};

    for (const item of items.slice(0, 5000)) {
      if (!item) continue;
      const name = sanitizeFileName(item.name);
      const category = sanitizeSegment(item.category, 'other');
      const sub = sanitizeSegment(item.sub, 'Phone');
      const device = boundDevice || sanitizeSegment(item.device || defaultDevice, 'Phone');
      const relPath = [device, category, sub, name].join('/');
      const dest = path.join(root, ...relPath.split('/'));
      const entry = index.files[relPath];
      const idKey = String(item.key || relPath);
      let matched = isSameEntry(entry, dest, item);

      if (!matched && item.sha256) {
        const dupHash = findDuplicateByHash(device, String(item.sha256));
        if (dupHash) matched = true;
      }
      if (!matched && item.key) {
        const bySource = sourceKeyIndex.get(`${device}|${String(item.key).slice(0, 240)}`);
        if (bySource && isSameEntry(bySource, diskPathForRel(bySource.path), item)) {
          matched = true;
        }
      }
      if (!matched && Number(item.size) > 0) {
        const byNameSize = nameSizeIndex.get(`${device}|${category}|${name.toLowerCase()}|${Number(item.size)}`);
        if (byNameSize && isSameEntry(byNameSize, diskPathForRel(byNameSize.path), item)) {
          matched = true;
        }
      }
      existing[idKey] = matched;
    }

    json(res, 200, { ok: true, serverId: id, existing });
  }

  async function handleUpload(req, res, url) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const name = sanitizeFileName(url.searchParams.get('name'));
    const category = sanitizeSegment(url.searchParams.get('category'), 'other');
    const sub = sanitizeSegment(url.searchParams.get('sub'), 'Phone');
    const device = sanitizeSegment(url.searchParams.get('device'), 'Phone');
    const modified = normalizeModifiedMs(url.searchParams.get('modified')) || Date.now();
    const sourceKey = String(url.searchParams.get('key') || '').slice(0, 240);
    // Device binding (same rule as /api/check): a supplied deviceId must
    // match the token's device, and the folder is derived from the token
    // record rather than trusting the client-supplied device name.
    const claimedDeviceId = String(url.searchParams.get('deviceId') || '');
    if (auth.via === 'token' && auth.device && claimedDeviceId && claimedDeviceId !== auth.device.id) {
      json(res, 403, { ok: false, error: 'This token belongs to a different device.' });
      return;
    }
    const effectiveDevice =
      auth.via === 'token' && auth.device && claimedDeviceId
        ? canonicalDeviceFolder(auth.device) || sanitizeSegment(auth.device.name || device, 'Phone')
        : device;

    const activeRoot = root;
    const tempDir = metaDir ? path.join(path.resolve(metaDir), 'tmp') : path.join(os.tmpdir(), 'pc-cloud-backup-tmp');
    await fs.promises.mkdir(tempDir, { recursive: true });
    // Bound every upload: check declared length against free space up front,
    // and cap the stream itself below so chunked/lying clients cannot fill
    // the disk (the PC must not become the next "storage full" problem).
    const tmpStats = await getDiskStats(tempDir);
    const freeLimit = tmpStats && tmpStats.freeBytes > FREE_SPACE_MARGIN_BYTES
      ? tmpStats.freeBytes - FREE_SPACE_MARGIN_BYTES
      : Infinity;
    const effectiveLimit = Math.min(uploadLimit, freeLimit);
    const declaredSize = Number(req.headers['content-length']) || 0;
    if (declaredSize > effectiveLimit) {
      json(res, 413, { ok: false, error: 'File is too large for the free space on this PC.' });
      return;
    }
    const tmp = path.join(tempDir, `.upload-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.tmp`);
    const out = fs.createWriteStream(tmp);
    const hash = crypto.createHash('sha256');
    const transferId = crypto.randomBytes(6).toString('hex');
    let size = 0;
    let aborted = false;
    let streamFinished = false;

    activeTransfers.set(transferId, { id: transferId, name, bytes: 0, startedAt: Date.now() });
    notify(true);

    const cleanup = () => {
      if (streamFinished) return;
      aborted = true;
      out.destroy();
      activeTransfers.delete(transferId);
      // Remove with a few retries: on Windows the handle may still be closing.
      (async () => {
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            await fs.promises.rm(tmp, { force: true });
            break;
          } catch {
            await new Promise((r) => setTimeout(r, 120));
          }
        }
      })();
    };

    try {
      await new Promise((resolve, reject) => {
        req.on('data', (chunk) => {
          if (aborted) return;
          size += chunk.length;
          if (size > effectiveLimit) {
            const err = new Error('File is too large. Upload cancelled before the PC disk could fill up.');
            err.statusCode = 413;
            cleanup();
            // Drain (discard) the rest of the body instead of destroying the
            // socket, so the client still receives the 413 response.
            req.resume();
            reject(err);
            return;
          }
          hash.update(chunk);
          const t = activeTransfers.get(transferId);
          if (t) t.bytes = size;
          notify(false);
        });
        req.on('error', reject);
        req.on('aborted', () => {
          cleanup();
          reject(new Error('Upload cancelled.'));
        });
        req.on('close', () => {
          if (!streamFinished && !req.complete) {
            cleanup();
            reject(new Error('Upload connection closed.'));
          }
        });
        out.on('error', reject);
        out.on('finish', () => {
          streamFinished = true;
          resolve();
        });
        req.pipe(out);
      });
      if (aborted) return;

      const sha256 = hash.digest('hex');

      const result = await enqueueWrite(async () => {
        if (root !== activeRoot) {
          throw new Error('Backup folder changed during upload.');
        }
        const activeIndex = index;
        const shouldWatermark = wmEnabled && isWatermarkable(name);
        const desiredWmVersion = shouldWatermark ? WATERMARK_VERSION : 0;

        // 1. Strict cross-type content deduplication: never copy the same file bytes twice for this device.
        // Prefer a copy with the desired watermark version so toggling the
        // watermark can create at most one extra versioned copy, never a
        // new copy on every upload.
        const dupByHash = findDuplicateByHash(effectiveDevice, sha256, desiredWmVersion);
        if (dupByHash) {
          const dupWmVersion = entryWatermarkVersion(dupByHash);
          if (dupWmVersion === desiredWmVersion || !shouldWatermark) {
            await fs.promises.rm(tmp, { force: true });
            return {
              skipped: true,
              duplicate: true,
              path: dupByHash.path,
              size: dupByHash.size,
              watermarked: !!dupByHash.watermarked,
              sha256,
            };
          }
        }

        // 2. Destination resolution (handles differing content sharing the same filename safely).
        const resolved = resolveDestination(effectiveDevice, category, sub, name, sourceKey);
        const relPath = resolved.relPath;
        const dest = resolved.dest;
        const relative = path.relative(activeRoot, dest);
        if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
          throw Object.assign(new Error('Invalid file path.'), { statusCode: 400 });
        }

        const old = activeIndex.files[relPath];
        const oldWmVersion =
          old && old.watermarkVersion != null
            ? Number(old.watermarkVersion) || 0
            : old && old.watermarked
              ? WATERMARK_VERSION
              : 0;

        if (old && old.sha256 === sha256 && fs.existsSync(dest) && oldWmVersion === desiredWmVersion) {
          await fs.promises.rm(tmp, { force: true });
          return {
            skipped: true,
            duplicate: true,
            path: relPath,
            size: old.size,
            watermarked: !!old.watermarked,
            sha256,
          };
        }

        const mark = shouldWatermark ? await applyWatermark(tmp, resolved.finalName) : { watermarked: false };
        let finalSize = size;
        try {
          finalSize = (await fs.promises.stat(tmp)).size;
        } catch {
          finalSize = size;
        }

        await fs.promises.mkdir(path.dirname(dest), { recursive: true });
        await fs.promises.rm(dest, { force: true });
        await moveFile(tmp, dest);

        const savedAt = Date.now();
        const entry = {
          path: relPath,
          name: resolved.finalName,
          category,
          sub,
          device: effectiveDevice,
          size: finalSize,
          originalSize: size,
          sha256,
          modified,
          savedAt,
          sourceKey: sourceKey || undefined,
          watermarked: !!mark.watermarked,
          watermarkVersion: desiredWmVersion,
        };
        activeIndex.files[relPath] = entry;
        statsCache = null;
        activeIndex.recent = [entry, ...activeIndex.recent.filter((item) => item.path !== relPath)].slice(0, RECENT_LIMIT);
        rebuildIndexes();
        await saveIndex(activeRoot, activeIndex, metaDir);
        await refreshDiskStats();
        return {
          skipped: false,
          duplicate: false,
          path: relPath,
          size: finalSize,
          watermarked: !!mark.watermarked,
          sha256,
        };
      });

      activeTransfers.delete(transferId);
      json(res, 200, { ok: true, ...result });
      notify(true);
    } catch (err) {
      activeTransfers.delete(transferId);
      await fs.promises.rm(tmp, { force: true }).catch(() => {});
      notify(true);
      if (!res.headersSent) {
        json(res, err?.statusCode || 500, { ok: false, error: err?.message || 'Upload failed.' });
      }
    }
  }

  function handleListFiles(req, res, url) {
    if (!requireAuth(req, res)) return;
    const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
    const categories = Array.from(
      new Set(
        url.searchParams
          .getAll('category')
          .flatMap((val) => String(val).split(','))
          .map((val) => val.trim().toLowerCase())
          .filter(Boolean)
      )
    );
    const devices = Array.from(
      new Set(
        url.searchParams
          .getAll('device')
          .flatMap((val) => String(val).split(','))
          .map((val) => val.trim())
          .filter(Boolean)
      )
    );
    const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
    const limit = Math.min(300, Math.max(1, Number(url.searchParams.get('limit')) || 120));

    let all = Object.values(index.files).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    // Hide ghost entries whose files were deleted from disk outside the app.
    all = all.filter(entryExistsOnDisk);
    const stats = buildStats();
    if (categories.length && !categories.includes('all')) {
      const categorySet = new Set(categories);
      all = all.filter((f) => categorySet.has(String(f.category || '').toLowerCase()));
    }
    if (devices.length) {
      const deviceSet = new Set(devices);
      all = all.filter((f) => deviceSet.has(f.device));
    }
    if (q) {
      all = all.filter(
        (f) =>
          String(f.name || '').toLowerCase().includes(q) ||
          String(f.sub || '').toLowerCase().includes(q) ||
          String(f.device || '').toLowerCase().includes(q)
      );
    }

    const slice = all.slice(offset, offset + limit);
    json(res, 200, {
      ok: true,
      serverId: id,
      total: all.length,
      totalBytes: stats.bytes,
      categories: stats.categories,
      devices: Object.keys(stats.devices),
      disk: diskStats,
      files: slice,
    });
  }

  async function handleDownload(req, res, url) {
    if (!requireAuth(req, res)) return;
    const relPath = String(url.searchParams.get('path') || '').replace(/^[\\/]+/, '');
    if (!relPath) {
      json(res, 400, { ok: false, error: 'path is required.' });
      return;
    }
    const target = resolveSafePath(root, relPath);
    if (!target) {
      json(res, 403, { ok: false, error: 'Access denied.' });
      return;
    }
    let stat;
    try {
      stat = await fs.promises.stat(target);
      if (!stat.isFile()) throw new Error('not file');
    } catch {
      json(res, 404, { ok: false, error: 'File not found on PC.' });
      return;
    }
    // Only indexed backup files may be downloaded. This blocks phone-side
    // downloads of .Trash contents (deleted files stay recoverable on the PC
    // itself) and of any other unindexed files that happen to sit in the
    // receive folder.
    const relKey = path.relative(root, target).split(path.sep).join('/');
    if (!index.files[relKey]) {
      json(res, 404, { ok: false, error: 'File not found on PC.' });
      return;
    }

    const fileName = path.basename(target);
    const headers = {
      'Content-Type': mimeForName(fileName),
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Accept-Ranges': 'bytes',
    };
    if (stat.size === 0) {
      res.writeHead(200, { ...headers, 'Content-Length': 0 });
      res.end();
      return;
    }
    // Single-range support so phone video players can seek/stream instead
    // of re-downloading the whole file from byte 0. Malformed or multi
    // ranges are ignored and the full file is served (lenient by design).
    let start = 0;
    let end = stat.size - 1;
    let partial = false;
    const rangeHeader = String(req.headers.range || '').trim();
    const rangeMatch = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
    if (rangeMatch && (rangeMatch[1] || rangeMatch[2])) {
      if (rangeMatch[1] && rangeMatch[2]) {
        start = Number(rangeMatch[1]);
        end = Number(rangeMatch[2]);
      } else if (rangeMatch[1]) {
        start = Number(rangeMatch[1]);
      } else {
        start = Math.max(0, stat.size - Number(rangeMatch[2]));
      }
      if (start > end || start >= stat.size) {
        res.writeHead(416, { ...headers, 'Content-Length': 0, 'Content-Range': `bytes */${stat.size}` });
        res.end();
        return;
      }
      end = Math.min(end, stat.size - 1);
      partial = true;
    }
    res.writeHead(partial ? 206 : 200, {
      ...headers,
      'Content-Length': end - start + 1,
      ...(partial ? { 'Content-Range': `bytes ${start}-${end}/${stat.size}` } : {}),
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = fs.createReadStream(target, { start, end });
    stream.on('error', (err) => {
      if (!res.headersSent) {
        json(res, 500, { ok: false, error: 'Download failed.' });
      } else {
        res.destroy(err);
      }
    });
    stream.pipe(res);
  }

  async function handleDelete(req, res) {
    if (!requireAuth(req, res)) return;
    let body = {};
    try {
      body = await readJsonBody(req);
    } catch (err) {
      json(res, 400, { ok: false, error: err?.message || 'Invalid JSON.' });
      return;
    }
    const relPath = String(body.path || '').replace(/^[\\/]+/, '');
    if (!relPath) {
      json(res, 400, { ok: false, error: 'path is required.' });
      return;
    }
    const target = resolveSafePath(root, relPath);
    if (!target) {
      json(res, 403, { ok: false, error: 'Access denied.' });
      return;
    }
    // Single files only: never move a whole folder to trash from the phone API.
    let targetStat = null;
    try {
      targetStat = await fs.promises.stat(target);
    } catch {
      targetStat = null;
    }
    if (targetStat && !targetStat.isFile()) {
      json(res, 400, { ok: false, error: 'Only a single file can be deleted. Folders cannot be deleted from here.' });
      return;
    }
    // Index keys always use forward slashes; resolve the request path variant
    // (backslashes, ./ segments) to that canonical key so entries are cleaned.
    const key = path.relative(root, target).split(path.sep).join('/');
    const activeRoot = root;
    try {
      await enqueueWrite(async () => {
        if (root !== activeRoot) {
          throw new Error('Backup folder changed during delete.');
        }
        if (fs.existsSync(target)) {
          const trashDest = path.join(activeRoot, '.Trash', `${Date.now()}-${path.basename(target)}`);
          await fs.promises.mkdir(path.dirname(trashDest), { recursive: true });
          await fs.promises.rename(target, trashDest);
        }
        delete index.files[key];
        statsCache = null;
        index.recent = index.recent.filter((item) => item.path !== key);
        rebuildIndexes();
        await saveIndex(activeRoot, index, metaDir);
        await refreshDiskStats();
      });
      notify(true);
      json(res, 200, { ok: true, path: key });
    } catch (err) {
      json(res, 500, { ok: false, error: err?.message || 'Delete failed.' });
    }
  }

  async function handleAiSummary(req, res) {
    if (!requireAuth(req, res)) return;
    try {
      const stats = buildStats();
      const recent = index.recent.slice(0, 8);
      const cacheKey = JSON.stringify({
        files: stats.files,
        bytes: stats.bytes,
        lastBackup: stats.lastBackup,
        recent: recent.map((r) => `${r.path}@${r.savedAt}`),
      });
      if (aiCache && aiCache.key === cacheKey && Date.now() - aiCache.at < aiCacheTtl) {
        return json(res, 200, { ok: true, ...aiCache.result, cached: true });
      }
      if (!aiInFlight && Date.now() - lastAiStartedAt < aiMinInterval) {
        return json(res, 429, { ok: false, error: 'AI summary was just generated. Please wait a few seconds and try again.' });
      }
      if (!aiInFlight) {
        lastAiStartedAt = Date.now();
        aiInFlight = routerPlus
          .summarizeBackupLibrary({ stats, recent })
          .then((result) => {
            aiCache = {
              key: cacheKey,
              at: Date.now(),
              result: { summary: result.text, model: result.model, requestId: result.requestId, cost: result.cost },
            };
            return result;
          })
          .finally(() => {
            aiInFlight = null;
          });
      }
      const result = await aiInFlight;
      json(res, 200, {
        ok: true,
        summary: result.text,
        model: result.model,
        requestId: result.requestId,
        cost: result.cost,
      });
    } catch (err) {
      const code = err?.code || 'routerplus_error';
      if (code === 'routerplus_not_configured') {
        json(res, 503, {
          ok: false,
          code,
          error: 'RouterPlus is not configured. Set ROUTERPLUS_API_KEY in the environment of the desktop app.',
        });
        return;
      }
      if (code === 'insufficient_quota') {
        json(res, 402, {
          ok: false,
          code,
          error: `RouterPlus credit is not enough. Add at least $25 at ${ROUTERPLUS_BILLING_URL} and try again.`,
          billingUrl: ROUTERPLUS_BILLING_URL,
        });
        return;
      }
      json(res, 502, {
        ok: false,
        code,
        error: err?.message || 'RouterPlus request failed.',
        requestId: err?.requestId || '',
        upstreamStatus: err?.upstreamStatus ?? null,
      });
    }
  }
  async function handle(req, res) {
    const url = new URL(req.url || '/', 'http://localhost');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (req.method === 'OPTIONS') {
      res.writeHead(405);
      res.end();
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/pair') {
      await handlePair(req, res);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/info') {
      if (!requireAuth(req, res)) return;
      json(res, 200, {
        app: APP_ID,
        serverId: id,
        version,
        hostName: os.hostname(),
        hostUrl: hostUrl(),
        port: actualPort,
        receiveDir: root,
        watermarkEnabled: wmEnabled,
        disk: diskStats,
      });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/state') {
      if (!requireAuth(req, res)) return;
      json(res, 200, basePublicState());
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/check') {
      await handleCheck(req, res);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/upload') {
      await handleUpload(req, res, url);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/files') {
      handleListFiles(req, res, url);
      return;
    }

    if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname === '/api/download') {
      await handleDownload(req, res, url);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/delete') {
      await handleDelete(req, res);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/ai/summary') {
      await handleAiSummary(req, res);
      return;
    }
    json(res, 404, { ok: false, error: 'Not found.' });
  }

  async function listenOn(candidate) {
    return new Promise((resolve, reject) => {
      const s = http.createServer((req, res) => {
        handle(req, res).catch((err) => {
          if (!res.headersSent) json(res, 500, { ok: false, error: err?.message || 'Server error.' });
        });
      });
      s.once('error', reject);
      s.listen(candidate, host, () => {
        s.removeListener('error', reject);
        s.on('error', () => {});
        resolve(s);
      });
    });
  }

  async function start() {
    await fs.promises.mkdir(root, { recursive: true });
    fs.promises.rmdir(path.join(root, '.tmp')).catch(() => {});
    // Sweep stale upload temp files left by previous crashes/aborts.
    try {
      const sweepDir = metaDir ? path.join(path.resolve(metaDir), 'tmp') : path.join(os.tmpdir(), 'pc-cloud-backup-tmp');
      await fs.promises.mkdir(sweepDir, { recursive: true });
      const leftovers = await fs.promises.readdir(sweepDir);
      await Promise.all(
        leftovers
          .filter((n) => n.startsWith('.upload-'))
          .map((n) => fs.promises.rm(path.join(sweepDir, n), { force: true }).catch(() => {}))
      );
    } catch {
      // sweep is best-effort
    }
    index = loadIndex(root, metaDir);
    statsCache = null;
    rebuildIndexes();
    await refreshDiskStats();
    let lastError = null;
    for (let i = 0; i < 10; i += 1) {
      const candidate = port + i;
      try {
        server = await listenOn(candidate);
        actualPort = candidate;
        notify(true);
        return state();
      } catch (err) {
        lastError = err;
        if (err && err.code !== 'EADDRINUSE') throw err;
      }
    }
    throw lastError || new Error('No free port found.');
  }

  async function stop() {
    if (!server) return;
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    server = null;
  }

  async function setReceiveDir(nextDir) {
    if (!nextDir) throw new Error('Folder is required.');
    const nextRoot = path.resolve(nextDir);
    await fs.promises.mkdir(nextRoot, { recursive: true });
    fs.promises.rmdir(path.join(nextRoot, '.tmp')).catch(() => {});
    // Serialize with in-flight uploads/deletes on the write chain: queued
    // writes finish against the old root first, then root+index swap
    // together, so nothing lands in the wrong folder mid-change.
    return enqueueWrite(async () => {
      root = nextRoot;
      index = loadIndex(root, metaDir);
      statsCache = null;
      rebuildIndexes();
      await refreshDiskStats();
      notify(true);
      return state();
    });
  }

  function setPairCode(nextCode) {
    const clean = String(nextCode || '').trim();
    if (!/^\d{6}$/.test(clean)) throw new Error('Pair code must be 6 digits.');
    code = clean;
    // A new pair code means fresh trust: previously issued device tokens
    // stop working and phones must pair again with the new code.
    if (devices.length) {
      devices = [];
      if (typeof onPairedDevicesChange === 'function') onPairedDevicesChange(devices);
    }
    notify(true);
    return state();
  }

  function setWatermarkEnabled(next) {
    wmEnabled = !!next;
    notify(true);
    return state();
  }

  function revokeDevice(deviceId) {
    devices = devices.filter((d) => d.id !== deviceId);
    if (typeof onPairedDevicesChange === 'function') onPairedDevicesChange(devices);
    notify(true);
    return state();
  }

  function listFilesLocal({ q = '', category = 'all', device = '', limit = 200 } = {}) {
    let all = Object.values(index.files).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    // Hide ghost entries whose files were deleted from disk outside the app.
    all = all.filter(entryExistsOnDisk);
    const deviceNames = Array.from(new Set(all.map((f) => f.device || 'Phone'))).sort();
    const deviceFilter = (Array.isArray(device) ? device : device ? [device] : []).map(String).filter(Boolean);
    if (deviceFilter.length) {
      const deviceSet = new Set(deviceFilter);
      all = all.filter((f) => deviceSet.has(f.device || 'Phone'));
    }
    if (category && category !== 'all') {
      all = all.filter((f) => String(f.category || '').toLowerCase() === String(category).toLowerCase());
    }
    const query = String(q || '').trim().toLowerCase();
    if (query) {
      all = all.filter(
        (f) =>
          String(f.name || '').toLowerCase().includes(query) ||
          String(f.sub || '').toLowerCase().includes(query) ||
          String(f.device || '').toLowerCase().includes(query)
      );
    }
    return { total: all.length, devices: deviceNames, files: all.slice(0, limit) };
  }

  return {
    start,
    stop,
    setReceiveDir,
    setPairCode,
    setWatermarkEnabled,
    revokeDevice,
    listFilesLocal,
    refreshDiskStats,
    getState: state,
    get indexPath() { return indexFileForRoot(metaDir, root); },
  };
}

module.exports = { APP_ID, createBackupServer, getLanAddresses, sanitizeFileName, sanitizeSegment };
