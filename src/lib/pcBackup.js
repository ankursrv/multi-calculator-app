import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Sends phone files to (and browses files from) the PC Cloud Backup desktop app on the same Wi-Fi.

export const DEFAULT_PORT = 47800;
const CACHE_BASE = FileSystem.cacheDirectory || '';
const CACHE_FOLDER = `${CACHE_BASE}pc-backup/`;
const DOWNLOAD_CACHE_FOLDER = `${CACHE_BASE}pc-drive-preview/`;
const CONNECTION_KEY = '@pc_backup_connection_v1';
const DONE_KEY = '@pc_backup_done_v1';
const DEVICE_ID_KEY = '@pc_backup_device_id_v1';
const DEVICE_NAME_KEY = '@pc_backup_device_name_v1';
const PREFS_KEY = '@pc_backup_prefs_v1';
const VALID_APP_IDS = new Set(['pc-cloud-backup', 'pc-claude-backup']);
const MAX_DONE = 25000;
const CONNECT_TIMEOUT_MS = 5000;
const MIN_UPLOAD_TIMEOUT_MS = 20000;
const UPLOAD_RATE_BYTES_PER_SEC = 256 * 1024;

export const DEFAULT_BACKUP_PREFS = {
  autoBackupEnabled: true,
  includeVideosInAuto: false,
  backgroundSyncEnabled: true,
};

function cancelledError() {
  const err = new Error('Backup cancelled.');
  err.name = 'AbortError';
  err.cancelled = true;
  return err;
}

function networkError(message, cause) {
  const err = new Error(message);
  err.network = true;
  if (cause) err.cause = cause;
  return err;
}

function localFileError(message, cause) {
  const err = new Error(message);
  err.local = true;
  if (cause) err.cause = cause;
  return err;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Live backup activity bus so mobile UI pills switch cleanly between online, offline, and syncing.
let activeSyncDepth = 0;
let currentActivity = { active: false, fileName: '', current: 0, total: 0 };
const activityListeners = new Set();

function emitActivity(patch) {
  currentActivity = { ...currentActivity, ...patch };
  activityListeners.forEach((fn) => {
    try {
      fn(currentActivity);
    } catch {
      // ignore subscriber errors
    }
  });
}

export function getBackupActivity() {
  return currentActivity;
}

export function subscribeBackupActivity(listener) {
  if (typeof listener !== 'function') return () => {};
  activityListeners.add(listener);
  listener(currentActivity);
  return () => activityListeners.delete(listener);
}

export function authHeaders(conn) {
  const headers = {};
  if (conn?.token) headers['x-device-token'] = String(conn.token);
  if (conn?.pairCode) headers['x-pair-code'] = String(conn.pairCode).trim();
  return headers;
}

export function normalizeServerUrl(input) {
  let value = String(input || '').trim();
  if (!value) return '';
  if (/^(javascript|data|file|vbscript|about):/i.test(value)) return '';
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`;
  value = value.replace(/\/+$/g, '');
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (!parsed.hostname) return '';
    if (!parsed.port) parsed.port = String(DEFAULT_PORT);
    return parsed.origin + (parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, ''));
  } catch {
    return '';
  }
}

export async function getDeviceId() {
  try {
    const existing = await AsyncStorage.getItem(DEVICE_ID_KEY);
    if (existing) return existing;
    const next = `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    await AsyncStorage.setItem(DEVICE_ID_KEY, next);
    return next;
  } catch {
    return getDeviceName().replace(/[^a-zA-Z0-9_-]/g, '_');
  }
}

export async function loadBackupPrefs() {
  try {
    const raw = await AsyncStorage.getItem(PREFS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') {
      return { ...DEFAULT_BACKUP_PREFS, ...parsed };
    }
  } catch {
    // use defaults
  }
  return { ...DEFAULT_BACKUP_PREFS };
}

export async function saveBackupPrefs(prefs) {
  const next = { ...DEFAULT_BACKUP_PREFS, ...(prefs || {}) };
  try {
    await AsyncStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    // non-fatal
  }
  return next;
}

export async function loadConnection() {
  try {
    const raw = await AsyncStorage.getItem(CONNECTION_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && parsed.url && (parsed.token || parsed.pairCode)) return parsed;
  } catch {
    // no saved connection
  }
  return null;
}

export async function saveConnection(connection) {
  if (!connection || !connection.url || (!connection.token && !connection.pairCode)) return;
  try {
    await AsyncStorage.setItem(
      CONNECTION_KEY,
      JSON.stringify({
        url: connection.url,
        hostUrl: connection.hostUrl || '',
        pairCode: connection.pairCode ? String(connection.pairCode) : '',
        token: connection.token ? String(connection.token) : '',
        serverId: connection.serverId || '',
        hostName: connection.hostName || 'PC',
        receiveDir: connection.receiveDir || '',
        deviceName: connection.deviceName ? String(connection.deviceName).trim().slice(0, 50) : '',
      })
    );
  } catch {
    // backup still works for this session
  }
}

export async function clearConnection() {
  try {
    await AsyncStorage.removeItem(CONNECTION_KEY);
  } catch {
    // not fatal
  }
}

export async function loadDoneMap() {
  try {
    const raw = await AsyncStorage.getItem(DONE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export async function saveDoneMap(map) {
  try {
    const entries = Object.entries(map || {});
    if (entries.length > MAX_DONE) {
      entries.sort((a, b) => (Number(a[1]) || 0) - (Number(b[1]) || 0));
      const trimmed = Object.fromEntries(entries.slice(entries.length - MAX_DONE));
      await AsyncStorage.setItem(DONE_KEY, JSON.stringify(trimmed));
      return;
    }
    await AsyncStorage.setItem(DONE_KEY, JSON.stringify(map || {}));
  } catch {
    // not fatal
  }
}

// Uses stable serverId (or receiveDir fallback) instead of volatile LAN IP so
// router DHCP changes do not force re-uploading already backed-up files.
export function itemSignature(item, connection) {
  const scope = connection?.serverId || connection?.receiveDir || connection?.url || '';
  return `${scope}|${item?.key || item?.uri || item?.name || ''}|${Number(item?.size) || 0}|${Number(item?.modified) || 0}`;
}

export function pickedContentSignature(item, connection) {
  if (!item || item.source !== 'picked') return '';
  const size = Number(item.size) || 0;
  if (size <= 0 || !item.name) return '';
  const scope = connection?.serverId || connection?.receiveDir || connection?.url || '';
  return `${scope}|picked|${item.category || 'other'}|${String(item.name).toLowerCase()}|${size}`;
}

export function markItemBackedUp(doneMap, item, connection) {
  if (!doneMap || !item || !connection) return;
  const now = Date.now();
  doneMap[itemSignature(item, connection)] = now;
  const pickedSig = pickedContentSignature(item, connection);
  if (pickedSig) doneMap[pickedSig] = now;
}

export function isItemBackedUp(item, connection, doneMap) {
  if (!item || !connection || !doneMap) return false;
  if (doneMap[itemSignature(item, connection)]) return true;
  const pickedSig = pickedContentSignature(item, connection);
  if (pickedSig && doneMap[pickedSig]) return true;
  // Backward compatibility for entries saved under the legacy URL-keyed signature.
  const legacy = `${connection?.url || ''}|${connection?.receiveDir || ''}|${item?.key || item?.uri || item?.name || ''}|${Number(item?.size) || 0}|${Number(item?.modified) || 0}`;
  return !!doneMap[legacy];
}

export function getDeviceName() {
  try {
    const raw = String(Constants.deviceName || '').trim();
    const brandRaw = String(Platform.constants?.Brand || Platform.constants?.Manufacturer || '').trim();
    const modelRaw = String(Platform.constants?.Model || '').trim();
    const brand = brandRaw ? brandRaw.charAt(0).toUpperCase() + brandRaw.slice(1) : '';
    const isGeneric = !raw || /^(android phone|phone|iphone|localhost|unknown)$/i.test(raw);
    if (!isGeneric) {
      if (brand && !raw.toLowerCase().includes(brand.toLowerCase())) {
        return `${brand} ${raw}`.slice(0, 50);
      }
      return raw.slice(0, 50);
    }
    if (brand || modelRaw) {
      const combined = modelRaw && brand && modelRaw.toLowerCase().startsWith(brand.toLowerCase())
        ? modelRaw
        : [brand, modelRaw].filter(Boolean).join(' ');
      if (combined) return combined.slice(0, 50);
    }
  } catch {
    // fall through
  }
  if (Platform.OS === 'android') return 'Android Phone';
  if (Platform.OS === 'ios') return 'iPhone';
  return 'Phone';
}

export async function connectionDeviceName(connection) {
  if (!connection?.deviceName || !String(connection.deviceName).trim()) {
    return loadDeviceName();
  }
  return String(connection.deviceName).trim().slice(0, 50);
}

export async function loadDeviceName() {
  try {
    const saved = await AsyncStorage.getItem(DEVICE_NAME_KEY);
    if (saved && saved.trim()) return saved.trim().slice(0, 50);
  } catch {
    // fall through
  }
  return getDeviceName();
}

export async function saveDeviceName(name) {
  const clean = String(name || '').trim().slice(0, 50) || getDeviceName();
  try {
    await AsyncStorage.setItem(DEVICE_NAME_KEY, clean);
  } catch {
    // non-fatal
  }
  return clean;
}

async function fetchJsonWithTimeout(url, options, { signal, timeoutMs = CONNECT_TIMEOUT_MS } = {}) {
  if (signal?.aborted) throw cancelledError();
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener?.('abort', onAbort, { once: true });

  try {
    const res = await fetch(url, { ...(options || {}), signal: controller.signal });
    return { res, timedOut };
  } catch (err) {
    if (signal?.aborted) throw cancelledError();
    const error = new Error(timedOut ? 'TIMEOUT' : err?.message || 'NETWORK');
    error.timedOut = timedOut;
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener?.('abort', onAbort);
  }
}

export async function pairDesktop(url, pairCode, { hostUrl = '', signal, timeoutMs = CONNECT_TIMEOUT_MS } = {}) {
  const cleanUrl = normalizeServerUrl(url);
  const cleanHostUrl = normalizeServerUrl(hostUrl);
  const cleanCode = String(pairCode || '').trim();
  if (!cleanUrl) throw new Error('Enter the PC address shown in the desktop app.');
  if (!cleanCode) throw new Error('Enter the 6 digit pair code.');

  const deviceId = await getDeviceId();
  const deviceName = await loadDeviceName();
  const candidates = [cleanUrl, ...(cleanHostUrl && cleanHostUrl !== cleanUrl ? [cleanHostUrl] : [])];

  let lastErr = null;
  for (const candidate of candidates) {
    try {
      const { res } = await fetchJsonWithTimeout(
        `${candidate}/api/pair`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-pair-code': cleanCode,
          },
          body: JSON.stringify({ deviceId, deviceName }),
        },
        { signal, timeoutMs }
      );
      if (res.status === 404) {
        // Fallback for older desktop versions without /api/pair
        return await connectDesktop(candidate, cleanCode, { signal, timeoutMs });
      }
      if (res.status === 429) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error || 'Too many wrong attempts. Wait 60 seconds.');
      }
      if (res.status === 401) throw new Error('Pair code is wrong. Check the code shown on the PC app.');
      if (!res.ok) throw new Error('PC app did not answer.');
      const info = await res.json();
      if (!info || !VALID_APP_IDS.has(info.app)) {
        throw new Error('This is not the PC Cloud Backup app.');
      }
      return {
        ...info,
        url: candidate,
        pairCode: cleanCode,
        deviceName,
      };
    } catch (err) {
      if (err?.cancelled) throw err;
      lastErr = err;
      if (err?.message && !/TIMEOUT|NETWORK|Network request failed/i.test(err.message)) {
        throw err;
      }
    }
  }

  if (lastErr?.timedOut) {
    throw new Error(
      'PC is not answering. Check that PC Cloud Backup is open, use the Wi-Fi address shown on the PC, and allow it in Windows Firewall.'
    );
  }
  throw new Error('PC not found. Check Wi-Fi and the address.');
}

export async function connectDesktop(connOrUrl, pairCodeOrOpts, maybeOpts) {
  let conn;
  let opts;
  if (typeof connOrUrl === 'object' && connOrUrl !== null) {
    conn = connOrUrl;
    opts = pairCodeOrOpts || {};
  } else {
    conn = { url: connOrUrl, pairCode: pairCodeOrOpts };
    opts = maybeOpts || {};
  }

  const cleanUrl = normalizeServerUrl(conn.url);
  const cleanHostUrl = normalizeServerUrl(conn.hostUrl);
  if (!cleanUrl) throw new Error('Enter the PC address shown in the desktop app.');

  const candidates = [cleanUrl, ...(cleanHostUrl && cleanHostUrl !== cleanUrl ? [cleanHostUrl] : [])];
  const headers = authHeaders(conn);
  let lastErr = null;

  for (const candidate of candidates) {
    try {
      const { res } = await fetchJsonWithTimeout(
        `${candidate}/api/info`,
        { method: 'GET', headers },
        opts
      );
      if (res.status === 429) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error || 'Too many wrong attempts. Wait 60 seconds.');
      }
      if (res.status === 401) {
        throw new Error(
          conn.token
            ? 'Device was disconnected from PC. Pair again using the 6 digit code.'
            : 'Pair code is wrong. Check the code shown on the PC app.'
        );
      }
      if (!res.ok) throw new Error('PC app did not answer.');
      let info;
      try {
        info = await res.json();
      } catch {
        throw new Error('PC app sent a bad answer.');
      }
      if (!info || !VALID_APP_IDS.has(info.app)) {
        throw new Error('This is not the PC Cloud Backup app.');
      }
      if (conn.serverId && info.serverId && conn.serverId !== info.serverId) {
        continue;
      }
      return {
        ...conn,
        ...info,
        url: candidate,
        pairCode: conn.pairCode ? String(conn.pairCode).trim() : '',
        token: conn.token || '',
        deviceName: conn.deviceName && String(conn.deviceName).trim() ? String(conn.deviceName).trim().slice(0, 50) : info.deviceName || '',
      };
    } catch (err) {
      if (err?.cancelled) throw err;
      lastErr = err;
      if (err?.message && !/TIMEOUT|NETWORK|Network request failed/i.test(err.message)) {
        throw err;
      }
    }
  }

  if (lastErr?.timedOut) {
    throw new Error(
      'PC is not answering. Check that PC Cloud Backup is open, use the Wi-Fi address shown on the PC, and allow it in Windows Firewall.'
    );
  }
  throw new Error('PC not found. Check Wi-Fi and the address.');
}

function runUploadWithGuard(promise, { signal, timeoutMs }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      promise.catch(() => {});
      reject(cancelledError());
      return;
    }
    let settled = false;
    let timer = null;
    const cleanup = () => {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
    };
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      fn(value);
    };
    const onAbort = () => finish(reject, cancelledError());

    timer = setTimeout(() => {
      const err = networkError('PC is not answering. Backup stopped.');
      err.timedOut = true;
      finish(reject, err);
    }, timeoutMs);
    signal?.addEventListener?.('abort', onAbort, { once: true });

    promise.then(
      (value) => finish(resolve, value),
      (err) => {
        if (signal?.aborted) {
          finish(reject, cancelledError());
        } else {
          const msg = String(err?.message || '');
          if (/isn't readable|isn't writable|doesn't exist|filenotfound|no such file|permission denied/i.test(msg)) {
            finish(reject, localFileError('This file could not be read from the phone.', err));
          } else {
            finish(reject, networkError('PC connection lost. Keep PC Cloud Backup open and try again.', err));
          }
        }
      }
    );
  });
}

async function localUploadUri(item) {
  let uri = String(item?.uri || '');
  if (!uri) throw localFileError('File has no path.');

  if (Platform.OS === 'android' && item?.source === 'media' && item?.id) {
    try {
      const contentUri = await MediaLibrary.getAssetContentUriAsync(String(item.id));
      if (contentUri) uri = contentUri;
    } catch {
      // fall back to existing URI
    }
  }

  if (CACHE_FOLDER && uri.startsWith(CACHE_FOLDER)) {
    return { uri, temp: false, size: 0 };
  }

  const needsCopy = uri.startsWith('content://') || uri.startsWith('ph://') || uri.startsWith('file://');
  if (!needsCopy) return { uri, temp: false, size: 0 };

  await FileSystem.makeDirectoryAsync(CACHE_FOLDER, { intermediates: true }).catch(() => {});
  const safeName = String(item?.name || 'file').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80) || 'file';
  const dest = `${CACHE_FOLDER}${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`;
  try {
    await FileSystem.copyAsync({ from: uri, to: dest });
    const copied = await FileSystem.getInfoAsync(dest);
    if (!copied || !copied.exists) throw new Error('Copied file is missing.');
  } catch (err) {
    if (uri.startsWith('file://')) {
      try {
        const info = await FileSystem.getInfoAsync(uri);
        if (info && info.exists) return { uri, temp: false, size: 0 };
      } catch {
        // fall through
      }
    }
    FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => {});
    throw localFileError('This file could not be read from the phone.', err);
  }
  return { uri: dest, temp: true, size: 0 };
}

export async function checkExistingOnPc(connection, items, deviceName, { signal } = {}) {
  const list = Array.isArray(items) ? items : [];
  const existingMap = {};
  if (!list.length || !connection?.url) return existingMap;
  const headers = {
    'Content-Type': 'application/json',
    ...authHeaders(connection),
  };
  const device = deviceName || (await connectionDeviceName(connection).catch(() => getDeviceName()));
  const clientId = await getDeviceId().catch(() => '');

  for (let i = 0; i < list.length; i += 400) {
    if (signal?.aborted) break;
    const chunk = list.slice(i, i + 400).map((item) => ({
      key: String(item?.key || item?.uri || item?.name || ''),
      name: String(item?.name || 'file'),
      category: String(item?.category || 'other'),
      sub: String(item?.album || item?.folder || (item?.source === 'picked' ? 'Picked' : 'Phone')),
      device,
      size: Number(item?.size) || 0,
      modified: Number(item?.modified) || 0,
    }));
    try {
      const { res } = await fetchJsonWithTimeout(
        `${connection.url}/api/check`,
        { method: 'POST', headers, body: JSON.stringify({ device, deviceId: clientId, items: chunk }) },
        { signal, timeoutMs: 8000 }
      );
      if (!res.ok) break;
      const body = await res.json();
      if (body && body.existing) {
        Object.assign(existingMap, body.existing);
      }
    } catch {
      break;
    }
  }
  return existingMap;
}

export async function uploadItem(connOrUrl, pairCode, item, deviceName, { signal } = {}) {
  if (signal?.aborted) throw cancelledError();
  const conn =
    typeof connOrUrl === 'object' && connOrUrl !== null
      ? connOrUrl
      : { url: connOrUrl, pairCode };

  activeSyncDepth += 1;
  emitActivity({ active: true, fileName: String(item?.name || 'file') });

  const local = await localUploadUri(item).catch((err) => {
    activeSyncDepth = Math.max(0, activeSyncDepth - 1);
    if (activeSyncDepth === 0) emitActivity({ active: false, fileName: '', current: 0, total: 0 });
    throw err;
  });
  if (signal?.aborted) {
    if (local.temp) FileSystem.deleteAsync(local.uri, { idempotent: true }).catch(() => {});
    activeSyncDepth = Math.max(0, activeSyncDepth - 1);
    if (activeSyncDepth === 0) emitActivity({ active: false, fileName: '', current: 0, total: 0 });
    throw cancelledError();
  }
  try {
    let localSize = Number(item?.size) || 0;
    try {
      const info = await FileSystem.getInfoAsync(local.uri);
      if (!info || !info.exists) {
        throw localFileError('This file could not be read from the phone.');
      }
      if (!localSize && info.size) localSize = Number(info.size) || 0;
    } catch (err) {
      if (err?.local) throw err;
    }

    const clientId = await getDeviceId().catch(() => '');
    const uploadDeviceName = deviceName || (await connectionDeviceName(conn).catch(() => getDeviceName()));
    const params = new URLSearchParams({
      name: String(item?.name || 'file'),
      category: String(item?.category || 'other'),
      sub: String(item?.album || item?.folder || (item?.source === 'picked' ? 'Picked' : 'Phone')),
      device: String(uploadDeviceName),
      deviceId: clientId,
      modified: String(item?.modified || 0),
      key: String(item?.key || ''),
    });
    const target = `${conn.url}/api/upload?${params.toString()}`;
    const sizeBytes = localSize;
    const timeoutMs = Math.max(
      MIN_UPLOAD_TIMEOUT_MS,
      Math.ceil((sizeBytes / UPLOAD_RATE_BYTES_PER_SEC) * 1000) + 10000
    );

    let res = null;
    let lastErr = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (signal?.aborted) throw cancelledError();
      try {
        res = await runUploadWithGuard(
          FileSystem.uploadAsync(target, local.uri, {
            httpMethod: 'POST',
            uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
            headers: {
              'Content-Type': 'application/octet-stream',
              ...authHeaders(conn),
            },
          }),
          { signal, timeoutMs }
        );
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        if (signal?.aborted || err?.name === 'AbortError' || err?.timedOut) throw err;
        if (attempt === 0) {
          console.warn('Upload attempt failed, retrying:', err?.cause?.message || err?.message);
          await delay(700);
        }
      }
    }
    if (lastErr) throw lastErr;
    if (!res || res.status < 200 || res.status >= 300) {
      let message = `Upload failed (${res?.status || 'network'}).`;
      try {
        const body = JSON.parse(res?.body || '{}');
        if (body?.error) message = body.error;
      } catch {
        // keep status message
      }
      throw new Error(message);
    }
    try {
      return JSON.parse(res.body || '{}');
    } catch {
      return { ok: true, skipped: false };
    }
  } finally {
    if (local.temp) {
      FileSystem.deleteAsync(local.uri, { idempotent: true }).catch(() => {});
    }
    activeSyncDepth = Math.max(0, activeSyncDepth - 1);
    if (activeSyncDepth === 0) {
      emitActivity({ active: false, fileName: '', current: 0, total: 0 });
    }
  }
}

export async function backupItems({ connection, url, pairCode, token, items, deviceName, onProgress, onItemDone, signal } = {}) {
  const conn = connection || { url, pairCode, token };
  const rawList = Array.isArray(items) ? items : [];
  const seenKeys = new Set();
  const list = rawList.filter((item) => {
    if (!item || !item.uri) return false;
    const k = String(item.key || item.uri || item.name || '');
    if (seenKeys.has(k)) return false;
    seenKeys.add(k);
    return true;
  });
  const device = deviceName || (await connectionDeviceName(conn).catch(() => getDeviceName()));
  let uploaded = 0;
  let skipped = 0;
  let failed = 0;
  let watermarked = 0;
  let lastError = '';
  let cancelled = false;

  activeSyncDepth += 1;
  emitActivity({ active: true, fileName: list[0]?.name || '', current: 0, total: list.length });

  try {
    // Pre-check with the PC so large files already present on PC skip zero-byte transfer.
    const preExisting = await checkExistingOnPc(conn, list, device, { signal });

    for (let i = 0; i < list.length; i += 1) {
      if (signal?.aborted) {
        cancelled = true;
        break;
      }
      const item = list[i];
      emitActivity({ active: true, fileName: item.name || '', current: i + 1, total: list.length });
      if (typeof onProgress === 'function') {
        onProgress({ current: i, total: list.length, item, uploaded, skipped, failed });
      }
      const checkKey = String(item?.key || item?.uri || item?.name || '');
      if (preExisting[checkKey]) {
        skipped += 1;
        if (typeof onItemDone === 'function') onItemDone(item);
        continue;
      }
      try {
        const res = await uploadItem(conn, conn.pairCode, item, device, { signal });
        if (res && res.skipped) skipped += 1;
        else uploaded += 1;
        if (res && res.watermarked) watermarked += 1;
        if (typeof onItemDone === 'function') onItemDone(item, res);
      } catch (err) {
        if (signal?.aborted || err?.name === 'AbortError') {
          cancelled = true;
          break;
        }
        failed += 1;
        lastError = err?.message || 'Upload failed.';
        if (err?.network) break;
      }
    }

    if (!cancelled && typeof onProgress === 'function') {
      onProgress({ current: list.length, total: list.length, item: null, uploaded, skipped, failed });
    }
    return { total: list.length, uploaded, skipped, failed, watermarked, lastError, cancelled };
  } finally {
    activeSyncDepth = Math.max(0, activeSyncDepth - 1);
    if (activeSyncDepth === 0) {
      emitActivity({ active: false, fileName: '', current: 0, total: 0 });
    }
  }
}

export async function autoBackup({ items, connection, onProgress } = {}) {
  const saved = connection || (await loadConnection());
  if (!saved || !saved.url || (!saved.token && !saved.pairCode)) {
    return { skipped: true, reason: 'no-connection', total: 0, uploaded: 0, skippedCount: 0, failed: 0 };
  }
  const list = (Array.isArray(items) ? items : []).filter((item) => item && item.uri);
  if (!list.length) {
    return { skipped: true, reason: 'no-files', total: 0, uploaded: 0, skippedCount: 0, failed: 0 };
  }

  let live;
  try {
    live = await connectDesktop(saved);
    await saveConnection(live);
  } catch {
    return { skipped: true, reason: 'offline', total: list.length, uploaded: 0, skippedCount: 0, failed: 0 };
  }

  const done = await loadDoneMap();
  const pending = list.filter((item) => !isItemBackedUp(item, live, done));
  if (!pending.length) {
    return { skipped: true, reason: 'up-to-date', total: list.length, uploaded: 0, skippedCount: 0, failed: 0 };
  }

  const activeDevice = await loadDeviceName();
  const result = await backupItems({
    connection: live,
    items: pending,
    deviceName: activeDevice,
    onProgress: (p) => {
      if (typeof onProgress === 'function') {
        onProgress({ ...p, pending: pending.length, totalAll: list.length });
      }
    },
    onItemDone: (item) => {
      markItemBackedUp(done, item, live);
    },
  });
  await saveDoneMap(done);
  return {
    ...result,
    total: pending.length,
    totalAll: list.length,
    pending: pending.length,
    ran: true,
  };
}

// ---- Two-way PC Drive browsing & restore ----

export async function fetchPcFiles(connection, { q = '', category = 'all', device = '', offset = 0, limit = 120, signal } = {}) {
  if (!connection?.url) throw new Error('PC is not connected.');
  const params = new URLSearchParams({
    q: String(q || ''),
    offset: String(offset),
    limit: String(limit),
  });
  const categories = Array.isArray(category) ? category : category ? [category] : [];
  const cats = categories.map(String).filter(Boolean);
  if (cats.length) cats.forEach((cat) => params.append('category', cat));
  else params.append('category', 'all');
  const devices = Array.isArray(device) ? device : device ? [device] : [];
  devices.filter(Boolean).forEach((dev) => params.append('device', String(dev)));
  const { res } = await fetchJsonWithTimeout(
    `${connection.url}/api/files?${params.toString()}`,
    { method: 'GET', headers: authHeaders(connection) },
    { signal, timeoutMs: 8000 }
  );
  if (!res.ok) throw new Error('Could not load files from PC.');
  return res.json();
}

export function pcDownloadUrl(connection, relPath) {
  return `${connection.url}/api/download?path=${encodeURIComponent(String(relPath || ''))}`;
}

export async function downloadPcFileToCache(connection, file) {
  if (!connection?.url || !file?.path) throw new Error('File path missing.');
  await FileSystem.makeDirectoryAsync(DOWNLOAD_CACHE_FOLDER, { intermediates: true }).catch(() => {});
  const safeName = String(file.name || 'file').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80) || 'file';
  const dest = `${DOWNLOAD_CACHE_FOLDER}${Date.now()}-${safeName}`;
  const res = await FileSystem.downloadAsync(pcDownloadUrl(connection, file.path), dest, {
    headers: authHeaders(connection),
  });
  if (!res || res.status < 200 || res.status >= 300) {
    throw new Error('Could not download file from PC.');
  }
  return res.uri;
}

export async function deletePcFile(connection, relPath) {
  if (!connection?.url || !relPath) throw new Error('File path missing.');
  const { res } = await fetchJsonWithTimeout(
    `${connection.url}/api/delete`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(connection),
      },
      body: JSON.stringify({ path: relPath }),
    },
    { timeoutMs: 6000 }
  );
  if (!res.ok) throw new Error('Could not remove file from PC.');
  return res.json();
}
