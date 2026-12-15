import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Sends phone files to the PC Claude Backup desktop app on the same Wi-Fi.
// The desktop app listens on port 47800 and accepts raw binary uploads.

export const DEFAULT_PORT = 47800;
const CACHE_BASE = FileSystem.cacheDirectory || '';
const CACHE_FOLDER = `${CACHE_BASE}pc-backup/`;
const CONNECTION_KEY = '@pc_backup_connection_v1';
const DONE_KEY = '@pc_backup_done_v1';
const MAX_DONE = 5000;
const CONNECT_TIMEOUT_MS = 6000;
const MIN_UPLOAD_TIMEOUT_MS = 20000;
const UPLOAD_RATE_BYTES_PER_SEC = 256 * 1024;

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
            finish(reject, networkError('PC connection lost. Keep PC Claude Backup open and try again.', err));
          }
        }
      }
    );
  });
}

export function normalizeServerUrl(input) {
  let value = String(input || '').trim();
  if (!value) return '';
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`;
  value = value.replace(/\/+$/g, '');
  const match = value.match(/^https?:\/\/[^/:]+/i);
  if (match && !/^https?:\/\/[^/]+:\d+/i.test(value)) {
    value = `${match[0]}:${DEFAULT_PORT}${value.slice(match[0].length)}`;
  }
  return value;
}

export async function loadConnection() {
  try {
    const raw = await AsyncStorage.getItem(CONNECTION_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && parsed.url && parsed.pairCode) return parsed;
  } catch {
    // no saved connection
  }
  return null;
}

export async function saveConnection(connection) {
  if (!connection || !connection.url || !connection.pairCode) return;
  try {
    await AsyncStorage.setItem(
      CONNECTION_KEY,
      JSON.stringify({
        url: connection.url,
        pairCode: String(connection.pairCode),
        hostName: connection.hostName || 'PC',
        receiveDir: connection.receiveDir || '',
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

export function itemSignature(item, connection) {
  const base = connection?.receiveDir || '';
  return `${connection?.url || ''}|${base}|${item?.key || item?.uri || item?.name || ''}|${Number(item?.size) || 0}|${Number(item?.modified) || 0}`;
}

export function getDeviceName() {
  try {
    const name = String(Constants.deviceName || '').trim();
    if (name) return name;
  } catch {
    // fall through
  }
  if (Platform.OS === 'android') return 'Android Phone';
  if (Platform.OS === 'ios') return 'iPhone';
  return 'Phone';
}

export async function connectDesktop(url, pairCode, { signal, timeoutMs = CONNECT_TIMEOUT_MS } = {}) {
  const cleanUrl = normalizeServerUrl(url);
  if (!cleanUrl) throw new Error('Enter the PC address shown in the desktop app.');
  if (signal?.aborted) throw cancelledError();

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener?.('abort', onAbort, { once: true });

  let res;
  try {
    res = await fetch(`${cleanUrl}/api/info`, {
      method: 'GET',
      headers: { 'x-pair-code': String(pairCode || '').trim() },
      signal: controller.signal,
    });
  } catch {
    if (signal?.aborted) throw cancelledError();
    if (timedOut)
      throw new Error(
        'PC is not answering. Check that PC Claude Backup is open, use the Wi-Fi address shown on the PC, and allow it in Windows Firewall.'
      );
    throw new Error('PC not found. Check Wi-Fi and the address.');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener?.('abort', onAbort);
  }
  if (res.status === 401) throw new Error('Pair code is wrong. Check the code shown on the PC app.');
  if (!res.ok) throw new Error('PC app did not answer.');
  let info;
  try {
    info = await res.json();
  } catch {
    throw new Error('PC app sent a bad answer.');
  }
  if (!info || info.app !== 'pc-claude-backup') {
    throw new Error('This is not the PC Claude Backup app.');
  }
  return { ...info, url: cleanUrl, pairCode: String(pairCode || '').trim() };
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

async function localUploadUri(item) {
  let uri = String(item?.uri || '');
  if (!uri) throw localFileError('File has no path.');

  // Android media assets give a file:// storage path. Scoped storage can block
  // that path, so ask MediaStore for the readable content:// URI first.
  if (Platform.OS === 'android' && item?.source === 'media' && item?.id) {
    try {
      const contentUri = await MediaLibrary.getAssetContentUriAsync(String(item.id));
      if (contentUri) uri = contentUri;
    } catch {
      // fall back to the URI we already have
    }
  }

  // Files already copied by us are ready for upload.
  if (CACHE_FOLDER && uri.startsWith(CACHE_FOLDER)) {
    return { uri, temp: false, size: 0 };
  }

  const needsCopy = uri.startsWith('content://') || uri.startsWith('ph://') || uri.startsWith('file://');
  if (!needsCopy) return { uri, temp: false, size: 0 };

  // Always upload from our own cache folder with a simple name. Uploads from
  // picker and SAF paths then fail less often on Android.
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
        // fall through to the readable error below
      }
    }
    FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => {});
    throw localFileError('This file could not be read from the phone.', err);
  }
  return { uri: dest, temp: true, size: 0 };
}

export async function uploadItem(url, pairCode, item, deviceName, { signal } = {}) {
  if (signal?.aborted) throw cancelledError();
  const local = await localUploadUri(item);
  if (signal?.aborted) {
    if (local.temp) FileSystem.deleteAsync(local.uri, { idempotent: true }).catch(() => {});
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
      // getInfoAsync can fail on some file URIs. Upload still tries.
    }

    const params = new URLSearchParams({
      name: String(item?.name || 'file'),
      category: String(item?.category || 'other'),
      sub: String(item?.album || item?.folder || (item?.source === 'picked' ? 'Picked' : 'Phone')),
      device: String(deviceName || getDeviceName()),
      modified: String(item?.modified || 0),
    });
    const target = `${url}/api/upload?${params.toString()}`;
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
              'x-pair-code': String(pairCode || ''),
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
        // keep the status message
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
  }
}

export async function backupItems({ url, pairCode, items, deviceName, onProgress, onItemDone, signal } = {}) {
  const list = Array.isArray(items) ? items : [];
  const device = deviceName || getDeviceName();
  let uploaded = 0;
  let skipped = 0;
  let failed = 0;
  let lastError = '';
  let cancelled = false;

  for (let i = 0; i < list.length; i += 1) {
    if (signal?.aborted) {
      cancelled = true;
      break;
    }
    const item = list[i];
    if (typeof onProgress === 'function') {
      onProgress({ current: i, total: list.length, item, uploaded, skipped, failed });
    }
    try {
      const res = await uploadItem(url, pairCode, item, device, { signal });
      if (res && res.skipped) skipped += 1;
      else uploaded += 1;
      if (typeof onItemDone === 'function') onItemDone(item);
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') {
        cancelled = true;
        break;
      }
      failed += 1;
      lastError = err?.message || 'Upload failed.';
      // If the PC is gone, do not wait on every remaining file.
      if (err?.network) break;
    }
  }

  if (!cancelled && typeof onProgress === 'function') {
    onProgress({ current: list.length, total: list.length, item: null, uploaded, skipped, failed });
  }
  return { total: list.length, uploaded, skipped, failed, lastError, cancelled };
}

// Auto backup: upload only files that are not marked as backed up for this PC folder.
export async function autoBackup({ items, connection, onProgress } = {}) {
  const saved = connection || (await loadConnection());
  if (!saved || !saved.url || !saved.pairCode) {
    return { skipped: true, reason: 'no-connection', total: 0, uploaded: 0, skippedCount: 0, failed: 0 };
  }
  const list = (Array.isArray(items) ? items : []).filter((item) => item && item.uri);
  if (!list.length) {
    return { skipped: true, reason: 'no-files', total: 0, uploaded: 0, skippedCount: 0, failed: 0 };
  }

  let live;
  try {
    live = await connectDesktop(saved.url, saved.pairCode);
  } catch {
    return { skipped: true, reason: 'offline', total: list.length, uploaded: 0, skippedCount: 0, failed: 0 };
  }

  const done = await loadDoneMap();
  const pending = list.filter((item) => !done[itemSignature(item, live)]);
  if (!pending.length) {
    return { skipped: true, reason: 'up-to-date', total: list.length, uploaded: 0, skippedCount: 0, failed: 0 };
  }

  const result = await backupItems({
    url: live.url,
    pairCode: live.pairCode,
    items: pending,
    deviceName: getDeviceName(),
    onProgress: (p) => {
      if (typeof onProgress === 'function') {
        onProgress({ ...p, pending: pending.length, totalAll: list.length });
      }
    },
    onItemDone: (item) => {
      done[itemSignature(item, live)] = Date.now();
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
