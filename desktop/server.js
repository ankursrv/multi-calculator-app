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

function sanitizeSegment(value, fallback) {
  const clean = String(value || '')
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '');
  const safe = clean.slice(0, 90);
  return safe || fallback;
}

function sanitizeFileName(value) {
  const base = String(value || '').split(/[\\/]/).pop() || '';
  const safe = sanitizeSegment(base, 'file');
  return safe === '.' || safe === '..' ? 'file' : safe;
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

function loadIndex(receiveDir, metaDir) {
  const target = indexFileForRoot(metaDir, receiveDir);
  try {
    const raw = fs.readFileSync(target, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      files: parsed && typeof parsed.files === 'object' && parsed.files ? parsed.files : {},
      recent: Array.isArray(parsed && parsed.recent) ? parsed.recent : [],
    };
  } catch {
    // Migrate legacy backup-index.json out of the user's visible backup folder if present.
    const legacy = path.join(receiveDir, INDEX_NAME);
    try {
      const raw = fs.readFileSync(legacy, 'utf8');
      const parsed = JSON.parse(raw);
      const data = {
        files: parsed && typeof parsed.files === 'object' && parsed.files ? parsed.files : {},
        recent: Array.isArray(parsed && parsed.recent) ? parsed.recent : [],
      };
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, JSON.stringify(data, null, 2), 'utf8');
      fs.rmSync(legacy, { force: true });
      return data;
    } catch {
      return { files: {}, recent: [] };
    }
  }
}

async function saveIndex(receiveDir, index, metaDir) {
  const target = indexFileForRoot(metaDir, receiveDir);
  await fs.promises.mkdir(path.dirname(target), { recursive: true });
  const tmp = `${target}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.promises.writeFile(tmp, JSON.stringify(index, null, 2), 'utf8');
  await fs.promises.rm(target, { force: true });
  await fs.promises.rename(tmp, target);
}

async function moveFile(src, dest) {
  try {
    await fs.promises.rename(src, dest);
  } catch (err) {
    if (err && err.code === 'EXDEV') {
      await fs.promises.copyFile(src, dest);
      await fs.promises.rm(src, { force: true });
    } else {
      throw err;
    }
  }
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
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  try {
    if (fs.existsSync(target)) {
      const realRoot = fs.realpathSync(resolvedRoot);
      const realTarget = fs.realpathSync(target);
      const realRel = path.relative(realRoot, realTarget);
      if (!realRel || realRel.startsWith('..') || path.isAbsolute(realRel)) return null;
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
} = {}) {
  if (!receiveDir) throw new Error('receiveDir is required');
  let root = path.resolve(receiveDir);
  let server = null;
  let actualPort = port;
  let index = loadIndex(root, metaDir);
  let code = String(pairCode || crypto.randomInt(100000, 1000000));
  const id = String(serverId || crypto.randomUUID());
  let wmEnabled = !!watermarkEnabled;
  let devices = Array.isArray(pairedDevices) ? pairedDevices.map((d) => ({ ...d })) : [];
  let diskStats = null;
  const activeTransfers = new Map();
  const authFailures = new Map();
  const hashIndex = new Map();
  const sourceKeyIndex = new Map();
  const nameSizeIndex = new Map();
  let writeChain = Promise.resolve();
  let lastNotifyAt = 0;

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
        if (!hashIndex.has(hk)) hashIndex.set(hk, entry);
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

  function findDuplicateByHash(device, sha256) {
    if (!sha256) return null;
    const entry = hashIndex.get(`${device}|${sha256}`);
    if (entry && entryExistsOnDisk(entry)) return entry;
    return null;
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

  function checkAuth(req) {
    if (isRateLimited(req)) return { ok: false, rateLimited: true };
    const headerCode = String(req.headers['x-pair-code'] || '').trim();
    if (headerCode && safeEqual(headerCode, code)) {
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
    return {
      files: files.length,
      bytes,
      lastBackup: index.recent[0]?.savedAt || 0,
      categories,
      devices: deviceStats,
    };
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
    if (!existing || !fs.existsSync(baseDest)) {
      return { relPath: baseRel, dest: baseDest, finalName: name };
    }
    if (!sourceKey || !existing.sourceKey || existing.sourceKey === sourceKey) {
      return { relPath: baseRel, dest: baseDest, finalName: name };
    }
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
    const itemMod = normalizeModifiedMs(item?.modified);
    const entryMod = normalizeModifiedMs(entry.modified);
    if (itemMod > 0 && entryMod > 0 && Math.abs(itemMod - entryMod) > 2000) return false;
    return true;
  }

  async function handlePair(req, res) {
    const auth = checkAuth(req);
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
    const deviceName = String(body.deviceName || 'Phone').trim().slice(0, 80) || 'Phone';
    const now = Date.now();
    let existing = devices.find((d) => d.id === deviceId);
    if (!existing) {
      existing = {
        id: deviceId,
        name: deviceName,
        token: crypto.randomBytes(24).toString('hex'),
        createdAt: now,
        lastSeenAt: now,
      };
      devices.push(existing);
    } else {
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
      watermarkEnabled: wmEnabled,
    });
  }

  async function handleCheck(req, res) {
    if (!requireAuth(req, res)) return;
    let body = {};
    try {
      body = await readJsonBody(req, 4 * 1024 * 1024);
    } catch (err) {
      json(res, 400, { ok: false, error: err?.message || 'Invalid JSON.' });
      return;
    }

    const items = Array.isArray(body.items) ? body.items : [];
    const defaultDevice = sanitizeSegment(body.device, 'Phone');
    const existing = {};

    for (const item of items.slice(0, 5000)) {
      if (!item) continue;
      const name = sanitizeFileName(item.name);
      const category = sanitizeSegment(item.category, 'other');
      const sub = sanitizeSegment(item.sub, 'Phone');
      const device = sanitizeSegment(item.device || defaultDevice, 'Phone');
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
    if (!requireAuth(req, res)) return;

    const name = sanitizeFileName(url.searchParams.get('name'));
    const category = sanitizeSegment(url.searchParams.get('category'), 'other');
    const sub = sanitizeSegment(url.searchParams.get('sub'), 'Phone');
    const device = sanitizeSegment(url.searchParams.get('device'), 'Phone');
    const modified = normalizeModifiedMs(url.searchParams.get('modified')) || Date.now();
    const sourceKey = String(url.searchParams.get('key') || '').slice(0, 240);

    const activeRoot = root;
    const tempDir = metaDir ? path.join(path.resolve(metaDir), 'tmp') : path.join(os.tmpdir(), 'pc-cloud-backup-tmp');
    await fs.promises.mkdir(tempDir, { recursive: true });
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
      fs.promises.rm(tmp, { force: true }).catch(() => {});
    };

    try {
      await new Promise((resolve, reject) => {
        req.on('data', (chunk) => {
          size += chunk.length;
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
        const dupByHash = findDuplicateByHash(device, sha256);
        if (dupByHash) {
          const dupWmVersion =
            dupByHash.watermarkVersion != null
              ? Number(dupByHash.watermarkVersion) || 0
              : dupByHash.watermarked
                ? WATERMARK_VERSION
                : 0;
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
        const resolved = resolveDestination(device, category, sub, name, sourceKey);
        const relPath = resolved.relPath;
        const dest = resolved.dest;
        const relative = path.relative(activeRoot, dest);
        if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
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
          device,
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
    const category = String(url.searchParams.get('category') || 'all').trim().toLowerCase();
    const device = String(url.searchParams.get('device') || '').trim();
    const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
    const limit = Math.min(300, Math.max(1, Number(url.searchParams.get('limit')) || 120));

    let all = Object.values(index.files).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
    const stats = buildStats();
    if (category && category !== 'all') {
      all = all.filter((f) => String(f.category || '').toLowerCase() === category);
    }
    if (device) {
      all = all.filter((f) => f.device === device);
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

    const fileName = path.basename(target);
    res.writeHead(200, {
      'Content-Type': mimeForName(fileName),
      'Content-Length': stat.size,
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
    fs.createReadStream(target).pipe(res);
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
    try {
      await enqueueWrite(async () => {
        if (fs.existsSync(target)) {
          const trashDest = path.join(root, '.Trash', `${Date.now()}-${path.basename(target)}`);
          await fs.promises.mkdir(path.dirname(trashDest), { recursive: true });
          await fs.promises.rename(target, trashDest);
        }
        delete index.files[relPath];
        index.recent = index.recent.filter((item) => item.path !== relPath);
        rebuildIndexes();
        await saveIndex(root, index, metaDir);
        await refreshDiskStats();
      });
      notify(true);
      json(res, 200, { ok: true, path: relPath });
    } catch (err) {
      json(res, 500, { ok: false, error: err?.message || 'Delete failed.' });
    }
  }

  async function handleAiSummary(req, res) {
    if (!requireAuth(req, res)) return;
    try {
      const result = await routerPlus.summarizeBackupLibrary({
        stats: buildStats(),
        recent: index.recent.slice(0, 8),
      });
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

    if (req.method === 'GET' && url.pathname === '/api/download') {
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
      s.listen(candidate, '0.0.0.0', () => {
        s.removeListener('error', reject);
        s.on('error', () => {});
        resolve(s);
      });
    });
  }

  async function start() {
    await fs.promises.mkdir(root, { recursive: true });
    fs.promises.rmdir(path.join(root, '.tmp')).catch(() => {});
    index = loadIndex(root, metaDir);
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
    await new Promise((resolve) => server.close(resolve));
    server = null;
  }

  async function setReceiveDir(nextDir) {
    if (!nextDir) throw new Error('Folder is required.');
    const nextRoot = path.resolve(nextDir);
    await fs.promises.mkdir(nextRoot, { recursive: true });
    fs.promises.rmdir(path.join(nextRoot, '.tmp')).catch(() => {});
    root = nextRoot;
    index = loadIndex(root, metaDir);
    rebuildIndexes();
    await refreshDiskStats();
    notify(true);
    return state();
  }

  function setPairCode(nextCode) {
    const clean = String(nextCode || '').trim();
    if (!/^\d{6}$/.test(clean)) throw new Error('Pair code must be 6 digits.');
    code = clean;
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
    const deviceNames = Array.from(new Set(all.map((f) => f.device || 'Phone'))).sort();
    if (device) {
      all = all.filter((f) => (f.device || 'Phone') === device);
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
