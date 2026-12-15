const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { applyWatermark } = require('./watermark');

const APP_ID = 'pc-claude-backup';
const INDEX_NAME = 'backup-index.json';
const RECENT_LIMIT = 100;

const VIRTUAL_ADAPTER_RE = /(vethernet|wsl|hyper-?v|docker|vmware|virtualbox|vbox|loopback|tailscale|zerotier|vpn|tap|tun|bluetooth|npcap|hamachi|radmin|utun|host-only|default switch)/i;
const WIFI_ADAPTER_RE = /(wi-?fi|wlan|wireless|wlp|wlx)/i;
const ETHERNET_ADAPTER_RE = /(ethernet|eth\d|en\d|lan|local area)/i;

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

function loadIndex(receiveDir) {
  try {
    const raw = fs.readFileSync(path.join(receiveDir, INDEX_NAME), 'utf8');
    const parsed = JSON.parse(raw);
    return {
      files: parsed && typeof parsed.files === 'object' && parsed.files ? parsed.files : {},
      recent: Array.isArray(parsed && parsed.recent) ? parsed.recent : [],
    };
  } catch {
    return { files: {}, recent: [] };
  }
}

async function saveIndex(receiveDir, index) {
  await fs.promises.mkdir(receiveDir, { recursive: true });
  const target = path.join(receiveDir, INDEX_NAME);
  const tmp = `${target}.tmp`;
  await fs.promises.writeFile(tmp, JSON.stringify(index, null, 2), 'utf8');
  await fs.promises.rm(target, { force: true });
  await fs.promises.rename(tmp, target);
}

function json(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'content-type, x-pair-code',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  });
  res.end(text);
}

function createBackupServer({ receiveDir, port = 47800, pairCode, version = '0.1.0', onUpdate } = {}) {
  if (!receiveDir) throw new Error('receiveDir is required');
  let root = path.resolve(receiveDir);
  let server = null;
  let actualPort = port;
  let index = loadIndex(root);
  const code = String(pairCode || Math.floor(100000 + Math.random() * 900000));

  function authed(req) {
    return String(req.headers['x-pair-code'] || '') === code;
  }

  function state() {
    const files = Object.values(index.files);
    const bytes = files.reduce((sum, file) => sum + (Number(file.size) || 0), 0);
    return {
      app: APP_ID,
      running: !!(server && server.listening),
      version,
      port: actualPort,
      pairCode: code,
      receiveDir: root,
      hostName: os.hostname(),
      addresses: getLanAddresses(actualPort),
      stats: {
        files: files.length,
        bytes,
        lastBackup: index.recent[0]?.savedAt || 0,
      },
      recent: index.recent.slice(0, 30),
    };
  }

  function notify() {
    if (typeof onUpdate === 'function') onUpdate(state());
  }

  async function handleUpload(req, res, url) {
    if (!authed(req)) {
      json(res, 401, { ok: false, error: 'Pair code is wrong.' });
      return;
    }

    const name = sanitizeFileName(url.searchParams.get('name'));
    const category = sanitizeSegment(url.searchParams.get('category'), 'other');
    const sub = sanitizeSegment(url.searchParams.get('sub'), 'Phone');
    const device = sanitizeSegment(url.searchParams.get('device'), 'Phone');
    const modified = Number(url.searchParams.get('modified')) || Date.now();
    const activeRoot = root;
    const activeIndex = index;
    const relPath = [device, category, sub, name].join('/');
    const dest = path.join(activeRoot, ...relPath.split('/'));
    const relative = path.relative(activeRoot, dest);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      json(res, 400, { ok: false, error: 'Invalid file path.' });
      return;
    }

    await fs.promises.mkdir(path.dirname(dest), { recursive: true });
    const tmp = path.join(path.dirname(dest), `.upload-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.tmp`);
    const out = fs.createWriteStream(tmp);
    const hash = crypto.createHash('sha256');
    let size = 0;
    let aborted = false;

    const cleanup = () => {
      aborted = true;
      out.destroy();
      fs.promises.rm(tmp, { force: true }).catch(() => {});
    };

    try {
      await new Promise((resolve, reject) => {
        req.on('data', (chunk) => {
          size += chunk.length;
          hash.update(chunk);
        });
        req.on('error', reject);
        req.on('aborted', () => {
          cleanup();
          reject(new Error('Upload cancelled.'));
        });
        out.on('error', reject);
        out.on('finish', resolve);
        req.pipe(out);
      });
      if (aborted) return;

      const sha256 = hash.digest('hex');
      const old = activeIndex.files[relPath];
      if (old && old.sha256 === sha256 && fs.existsSync(dest)) {
        await fs.promises.rm(tmp, { force: true });
        json(res, 200, { ok: true, skipped: true, path: relPath, size });
        return;
      }

      const mark = await applyWatermark(tmp, name);
      let finalSize = size;
      try {
        finalSize = (await fs.promises.stat(tmp)).size;
      } catch {
        finalSize = size;
      }

      await fs.promises.rm(dest, { force: true });
      await fs.promises.rename(tmp, dest);

      const savedAt = Date.now();
      const entry = {
        path: relPath,
        name,
        category,
        sub,
        device,
        size: finalSize,
        sha256,
        modified,
        savedAt,
        watermarked: !!mark.watermarked,
      };
      activeIndex.files[relPath] = entry;
      activeIndex.recent = [entry, ...activeIndex.recent.filter((item) => item.path !== relPath)].slice(0, RECENT_LIMIT);
      await saveIndex(activeRoot, activeIndex);
      json(res, 200, { ok: true, skipped: false, path: relPath, size });
      notify();
    } catch (err) {
      await fs.promises.rm(tmp, { force: true }).catch(() => {});
      if (!res.headersSent) json(res, 500, { ok: false, error: err?.message || 'Upload failed.' });
    }
  }

  async function handle(req, res) {
    const url = new URL(req.url || '/', 'http://localhost');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'content-type, x-pair-code');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/info') {
      if (!authed(req)) {
        json(res, 401, { ok: false, error: 'Pair code is wrong.' });
        return;
      }
      const current = state();
      json(res, 200, {
        app: current.app,
        version: current.version,
        hostName: current.hostName,
        port: current.port,
        receiveDir: current.receiveDir,
      });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/state') {
      json(res, 200, state());
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/upload') {
      await handleUpload(req, res, url);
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
        // Listening socket errors after start must not crash the app.
        s.on('error', () => {});
        resolve(s);
      });
    });
  }

  async function start() {
    await fs.promises.mkdir(root, { recursive: true });
    index = loadIndex(root);
    let lastError = null;
    for (let i = 0; i < 10; i += 1) {
      const candidate = port + i;
      try {
        server = await listenOn(candidate);
        actualPort = candidate;
        notify();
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
    root = nextRoot;
    index = loadIndex(root);
    notify();
    return state();
  }

  return {
    start,
    stop,
    setReceiveDir,
    getState: state,
    get indexPath() { return path.join(root, INDEX_NAME); },
  };
}

module.exports = { APP_ID, createBackupServer, getLanAddresses, sanitizeFileName, sanitizeSegment };
