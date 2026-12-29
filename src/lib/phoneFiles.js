import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as MediaLibrary from 'expo-media-library/legacy';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Reads what the phone lets an app see, in two parts:
//  1. Media library (photos / videos) - auto listed after permission.
//  2. User picked folders (Download, Documents, WhatsApp/Documents ...) - SAF,
//     Android only. The OS gives no app a way to list the whole phone on its
//     own, so documents / PDFs / text files come from these folders.

const FOLDERS_KEY = '@pc_storage_folders_v1';
const HIDDEN_KEY = '@pc_storage_hidden_v1';
const SYNC_ENABLED_KEY = '@pc_phone_sync_enabled_v1';
const MAX_MEDIA = 20000; // cap scan at 20,000 items for smooth performance
const MAX_HIDDEN = 5000;

// Request photo, video, and audio so all phone media syncs into the app.
// Falls back to ['photo', 'video'] if audio permission is unavailable/denied.
const GRANULAR = ['photo', 'video', 'audio'];
const GRANULAR_FALLBACK = ['photo', 'video'];

// Category order shown in the UI. `media` = from media library, `file` = from folders.
export const FILE_CATEGORIES = [
  { id: 'all', label: 'All', icon: 'view-grid-outline' },
  { id: 'photo', label: 'Photos', icon: 'image-outline' },
  { id: 'video', label: 'Videos', icon: 'video-outline' },
  { id: 'screenshot', label: 'Screenshots', icon: 'cellphone-screenshot' },
  { id: 'whatsapp', label: 'WhatsApp', icon: 'whatsapp' },
  { id: 'instagram', label: 'Instagram', icon: 'instagram' },
  { id: 'audio', label: 'Audio', icon: 'music-note-outline' },
  { id: 'pdf', label: 'Documents', icon: 'file-document-outline' },
  { id: 'archive', label: 'Zip / APK', icon: 'package-variant-closed' },
];

export const supported = () => Platform.OS !== 'web';

// Expo Go cannot ask for the full gallery on Android 13+ (Google's rule: an app
// that asks for all photos must be installed for real). Reading the photos the
// user has already allowed still works, so we try that first.
export const isExpoGo = () =>
  Constants.executionEnvironment === 'storeClient' || Constants.appOwnership === 'expo';

const basePermission = (res) => ({
  granted: !!res?.granted,
  status: res?.status || (res?.granted ? 'granted' : 'undetermined'),
  canAskAgain: res?.canAskAgain !== false,
  limited: res?.accessPrivileges === 'limited',
});

export async function getPermissionInfo() {
  if (!supported()) return { granted: false, status: 'unavailable', canAskAgain: false };
  try {
    let res = await MediaLibrary.getPermissionsAsync(false, GRANULAR);
    if (!res?.granted) {
      const fb = await MediaLibrary.getPermissionsAsync(false, GRANULAR_FALLBACK);
      if (fb?.granted) res = fb;
    }
    return { ...basePermission(res), expoGo: isExpoGo() };
  } catch (e) {
    if (isExpoGo()) return { granted: false, status: 'expo-go', canAskAgain: false, reason: 'expoGo' };
    return { granted: false, status: 'error', canAskAgain: true, message: e?.message || 'error' };
  }
}

export async function askPermission() {
  if (!supported()) return { granted: false, status: 'unavailable' };
  try {
    let res = await MediaLibrary.requestPermissionsAsync(false, GRANULAR);
    if (!res?.granted) {
      const fb = await MediaLibrary.requestPermissionsAsync(false, GRANULAR_FALLBACK);
      if (fb?.granted) res = fb;
    }
    return { ...basePermission(res), expoGo: isExpoGo() };
  } catch (e) {
    // Expo Go refuses this request on Android 13+; the picker path still works.
    if (isExpoGo()) return { granted: false, status: 'expo-go', canAskAgain: false, reason: 'expoGo' };
    return { granted: false, status: 'error', canAskAgain: false, message: e?.message || 'error' };
  }
}

export async function loadPhoneSyncEnabled() {
  try {
    const raw = await AsyncStorage.getItem(SYNC_ENABLED_KEY);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return null;
  } catch {
    return null;
  }
}

export async function savePhoneSyncEnabled(enabled) {
  try {
    await AsyncStorage.setItem(SYNC_ENABLED_KEY, enabled ? 'true' : 'false');
  } catch {
    // not fatal
  }
}

// Opens the system sheet where the user adds more photos to a "limited" grant.
export async function selectMorePhotos() {
  if (!supported()) return { ok: false, reason: 'unsupported' };
  try {
    if (typeof MediaLibrary.presentPermissionsPickerAsync === 'function') {
      await MediaLibrary.presentPermissionsPickerAsync(['photo', 'video']);
      return { ok: true };
    }
    return { ok: false, reason: 'unavailable' };
  } catch (e) {
    return { ok: false, reason: e?.message || 'picker' };
  }
}

function classifyByAlbum(albumTitle, filename, mediaType) {
  const title = (albumTitle || '').toLowerCase();
  const name = (filename || '').toLowerCase();
  if (title.includes('whatsapp')) return 'whatsapp';
  if (title.includes('instagram')) return 'instagram';
  if (title.includes('screenshot') || name.startsWith('screenshot') || name.includes('screen_shot')) {
    return 'screenshot';
  }
  return mediaType; // 'photo' | 'video' | 'audio'
}

function classifyByExt(name) {
  const ext = (name || '').split('.').pop().toLowerCase();
  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'heic', 'heif'].includes(ext)) return 'photo';
  if (['mp4', 'mkv', 'avi', 'mov', '3gp', 'webm', 'm4v'].includes(ext)) return 'video';
  if (['mp3', 'm4a', 'wav', 'aac', 'ogg', 'opus', 'flac'].includes(ext)) return 'audio';
  if (ext === 'pdf') return 'pdf';
  if (['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods'].includes(ext)) return 'pdf';
  if (['txt', 'md', 'csv', 'json', 'log', 'xml', 'html', 'htm', 'ini', 'yaml', 'yml', 'rtf'].includes(ext)) return 'pdf';
  if (['zip', 'rar', '7z', 'apk', 'tar', 'gz'].includes(ext)) return 'archive';
  return 'other';
}

// Only images/videos can be drawn in the grid.
export const isVisual = (item) => !!item && (item.category === 'photo' || item.category === 'video' || item.category === 'screenshot' ||
  item.category === 'whatsapp' || item.category === 'instagram');

export function prettySize(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function normalizeModifiedMs(ts) {
  const n = Number(ts) || 0;
  if (n <= 0) return 0;
  return n >= 1e9 && n < 1e11 ? Math.round(n * 1000) : Math.round(n);
}

export function dedupePhoneItems(items) {
  const list = Array.isArray(items) ? items : [];
  const seenKeys = new Set();
  const seenMeta = new Set();
  const out = [];
  for (const item of list) {
    if (!item) continue;
    const key = String(item.key || item.uri || '');
    if (key && seenKeys.has(key)) continue;
    const size = Number(item.size) || 0;
    const name = String(item.name || '').toLowerCase();
    const mod = normalizeModifiedMs(item.modified);
    if (size > 0 && name) {
      const metaKey = `${name}|${size}|${mod > 0 ? Math.round(mod / 2000) : 0}`;
      if (seenMeta.has(metaKey)) continue;
      seenMeta.add(metaKey);
    }
    if (key) seenKeys.add(key);
    out.push(item);
  }
  return out;
}

function formatDuration(seconds) {
  const s = Math.round(Number(seconds) || 0);
  if (!s) return '';
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

async function loadAlbumTitles() {
  const map = {};
  try {
    const albums = await MediaLibrary.getAlbumsAsync({ includeSmartAlbums: true });
    albums.forEach((album) => {
      map[album.id] = album.title;
    });
  } catch {
    // Album names are a nice extra, not a requirement.
  }
  return map;
}

// Reads the media library page by page. Returns plain objects (no native refs)
// so the screen can keep them in state.
export async function scanMediaLibrary({ max = MAX_MEDIA } = {}) {
  if (!supported()) return { ok: false, reason: 'unsupported', items: [] };
  try {
    let perm = await MediaLibrary.getPermissionsAsync(false, GRANULAR);
    let mediaTypesToQuery = ['photo', 'video', 'audio'];
    if (!perm.granted) {
      const fbPerm = await MediaLibrary.getPermissionsAsync(false, GRANULAR_FALLBACK);
      if (!fbPerm.granted) return { ok: false, reason: 'denied', items: [], limited: false };
      perm = fbPerm;
      mediaTypesToQuery = ['photo', 'video'];
    }

    const albumTitles = await loadAlbumTitles();
    const items = [];
    let after;
    let guard = 0;

    while (items.length < max && guard < 250) {
      guard += 1;
      let page;
      try {
        page = await MediaLibrary.getAssetsAsync({
          first: 100,
          after,
          mediaType: mediaTypesToQuery,
          sortBy: 'creationTime',
        });
      } catch (pageErr) {
        if (mediaTypesToQuery.includes('audio')) {
          mediaTypesToQuery = ['photo', 'video'];
          page = await MediaLibrary.getAssetsAsync({
            first: 100,
            after,
            mediaType: mediaTypesToQuery,
            sortBy: 'creationTime',
          });
        } else {
          throw pageErr;
        }
      }
      const assets = page.assets || [];
      if (!assets.length) break;

      assets.forEach((asset) => {
        const mediaType =
          asset.mediaType === 'video'
            ? 'video'
            : asset.mediaType === 'audio'
              ? 'audio'
              : 'photo';
        const albumTitle = albumTitles[asset.albumId] || '';
        const category = classifyByAlbum(albumTitle, asset.filename, mediaType);
        items.push({
          key: `media-${asset.id}`,
          id: asset.id,
          source: 'media',
          uri: asset.uri,
          name: asset.filename || 'file',
          type: mediaType,
          category,
          album: albumTitle,
          width: asset.width || 0,
          height: asset.height || 0,
          duration: formatDuration(asset.duration),
          size: 0,
          modified: normalizeModifiedMs(asset.modificationTime || asset.creationTime || 0),
        });
      });

      if (!page.hasNextPage) break;
      after = page.endCursor;
      if (!after) break;
    }

    return {
      ok: true,
      items,
      limited: perm.accessPrivileges === 'limited',
      truncated: items.length >= max,
    };
  } catch (e) {
    const message = e?.message || 'Media library read fail';
    const permission = /permission|denied|security/i.test(message);
    return { ok: false, reason: permission ? 'denied' : message, items: [] };
  }
}

// Works even in Expo Go: the user picks the photos/videos, so the OS needs no
// full gallery permission. Items live only in memory (no URI permission kept).
export async function pickDocuments({ limit = 100 } = {}) {
  try {
    const res = await DocumentPicker.getDocumentAsync({
      type: [
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-powerpoint',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'text/plain',
        '*/*',
      ],
      multiple: true,
      copyToCacheDirectory: true,
    });
    if (res.canceled) return { ok: false, reason: 'cancelled', items: [] };
    const assets = Array.isArray(res.assets) ? res.assets : (res.uri ? [res] : []);
    const items = assets.slice(0, limit).map((asset, index) => {
      const name = asset.name || `file-${index + 1}`;
      const category = classifyByExt(name);
      return {
        key: `doc-${asset.uri || asset.id || index}-${index}`,
        id: asset.uri || asset.id || String(index),
        source: 'picked',
        uri: asset.uri,
        name,
        type: 'file',
        category,
        album: 'Picked',
        size: asset.size || 0,
        modified: 0,
        duration: '',
      };
    });
    return { ok: true, items };
  } catch (e) {
    return { ok: false, reason: e?.message || 'File picker did not open', items: [] };
  }
}

export async function pickFromGallery({ limit = 300 } = {}) {
  try {
    // The system gallery picker needs no permission on Android 13+ / iOS, so
    // ask for nothing here (a permission request fails inside Expo Go).
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      allowsMultipleSelection: true,
      selectionLimit: limit,
    });
    if (res.canceled) return { ok: false, reason: 'cancelled', items: [] };

    const items = (res.assets || []).map((asset, index) => {
      const isVideo = asset.type === 'video' || String(asset.mimeType || '').startsWith('video');
      const name = asset.fileName || `${isVideo ? 'video' : 'photo'}-${index + 1}`;
      const category = isVideo ? 'video' : classifyByAlbum('', name, 'photo');
      return {
        key: `pick-${asset.assetId || asset.uri}-${index}`,
        id: asset.assetId || asset.uri,
        source: 'picked',
        uri: asset.uri,
        name,
        type: isVideo ? 'video' : 'photo',
        category,
        album: 'Gallery',
        width: asset.width || 0,
        height: asset.height || 0,
        duration: formatDuration(isVideo ? (asset.duration || 0) / 1000 : 0),
        size: asset.fileSize || 0,
        modified: 0,
      };
    });
    return { ok: true, items };
  } catch (e) {
    return { ok: false, reason: e?.message || 'Gallery nahi khuli', items: [] };
  }
}

// ---- Folders (SAF, Android only) ----

// A tree URI looks like:
//   content://com.android.externalstorage.documents/tree/primary%3ADCIM%2FCamera
// The folder name the user picked is "DCIM/Camera", not "primary".
export function folderNameFromUri(uri) {
  try {
    const last = decodeURIComponent(String(uri || '').split('/').pop() || '');
    const path = last.includes(':') ? last.slice(last.indexOf(':') + 1) : last;
    const clean = path.replace(/^\/+|\/+$/g, '');
    if (clean) return clean;
  } catch {
    // fall through
  }
  return 'Folder';
}

export async function loadFolders() {
  try {
    const raw = await AsyncStorage.getItem(FOLDERS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(parsed) ? parsed : [];
    let changed = false;
    const fixed = list.map((folder) => {
      const name = folderNameFromUri(folder.uri);
      if (name && name !== folder.name) {
        changed = true;
        return { ...folder, name };
      }
      return folder;
    });
    if (changed) await saveFolders(fixed);
    return fixed;
  } catch {
    return [];
  }
}

async function saveFolders(list) {
  try {
    await AsyncStorage.setItem(FOLDERS_KEY, JSON.stringify(list));
  } catch {
    // not fatal
  }
}

export async function pickFolder() {
  if (Platform.OS !== 'android') {
    return { ok: false, reason: 'Sirf Android par folder add ho sakta hai.' };
  }
  try {
    const res = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
    if (!res.granted) return { ok: false, reason: 'cancelled' };
    const uri = res.directoryUri;
    const name = folderNameFromUri(uri);
    const list = await loadFolders();
    if (!list.some((f) => f.uri === uri)) {
      list.push({ uri, name });
      await saveFolders(list);
    }
    return { ok: true, folder: { uri, name } };
  } catch (e) {
    return { ok: false, reason: e?.message || 'Folder add nahi hua' };
  }
}

export async function removeFolder(uri) {
  const list = await loadFolders();
  const next = list.filter((f) => f.uri !== uri);
  await saveFolders(next);
  return next;
}

const MAX_FOLDER_FILES = 5000;
const MAX_FOLDER_DEPTH = 4;

// Lists the files inside a folder, including its sub folders (DCIM/Camera,
// Pictures/Screenshots, WhatsApp Media ...).
async function readFolder(uri, folder, items, depth) {
  if (items.length >= MAX_FOLDER_FILES) return;
  const children = await FileSystem.StorageAccessFramework.readDirectoryAsync(uri);

  for (const child of children) {
    if (items.length >= MAX_FOLDER_FILES) return;
    let info = null;
    try {
      info = await FileSystem.getInfoAsync(child);
    } catch {
      info = null;
    }

    if (info && info.isDirectory) {
      if (depth < MAX_FOLDER_DEPTH) await readFolder(child, folder, items, depth + 1);
      continue;
    }

    const decoded = decodeURIComponent(child.split('/').pop() || '');
    const name = decoded.replace(/^document\//, '').split('/').pop() || 'file';
    const category = classifyByExt(name);
    items.push({
      key: `file-${child}`,
      uri: child,
      source: 'folder',
      folder: folder.name,
      folderUri: folder.uri,
      name,
      type: 'file',
      category,
      size: info?.size || 0,
      modified: normalizeModifiedMs(info?.modificationTime || 0),
      duration: '',
    });
  }
}

export async function scanFolders(folders) {
  if (!folders || !folders.length) return { ok: true, items: [], stale: [] };
  const items = [];
  const stale = [];

  for (const folder of folders) {
    try {
      await readFolder(folder.uri, folder, items, 0);
    } catch {
      // The OS forgot the permission (usually after a restart): ask again.
      stale.push(folder);
    }
  }

  items.sort((a, b) => (b.modified || 0) - (a.modified || 0));
  return { ok: true, items, stale };
}

// ---- Hidden files (removed from the list, not from the phone) ----

export async function loadHidden() {
  try {
    const raw = await AsyncStorage.getItem(HIDDEN_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function hideItem(key) {
  const list = await loadHidden();
  if (list.includes(key)) return list;
  const next = [key, ...list].slice(0, MAX_HIDDEN);
  try {
    await AsyncStorage.setItem(HIDDEN_KEY, JSON.stringify(next));
  } catch {
    // not fatal
  }
  return next;
}

export async function clearHidden() {
  try {
    await AsyncStorage.removeItem(HIDDEN_KEY);
  } catch {
    // not fatal
  }
  return [];
}

export function countByCategory(items) {
  const counts = { all: items.length };
  items.forEach((item) => {
    counts[item.category] = (counts[item.category] || 0) + 1;
  });
  return counts;
}

export function filterByCategory(items, categoryId) {
  if (categoryId === 'all') return items;
  return items.filter((item) => item.category === categoryId);
}

export function isPdfFile(item) {
  const ext = String(item?.name || '').split('.').pop().toLowerCase();
  return ext === 'pdf';
}

// Gives a readable URI inside app cache/files so FileProvider (Sharing.shareAsync)
// and PDF/text readers always have permission, even for external file:// or SAF content:// URIs.
export async function getReadableUri(item) {
  let uri = String(item?.uri || '');
  if (!uri) throw new Error('File has no path.');
  if (Platform.OS === 'android' && item?.source === 'media' && item?.id) {
    try {
      const contentUri = await MediaLibrary.getAssetContentUriAsync(String(item.id));
      if (contentUri) uri = contentUri;
    } catch {
      // keep the original URI
    }
  }
  const cacheBase = FileSystem.cacheDirectory || '';
  const docBase = FileSystem.documentDirectory || '';
  const insideAppSandbox =
    uri.startsWith('file://') &&
    ((cacheBase && uri.startsWith(cacheBase)) || (docBase && uri.startsWith(docBase)));
  if (insideAppSandbox) {
    return { uri, temp: false };
  }
  if (!cacheBase) return { uri, temp: false };

  const folder = `${cacheBase}preview/`;
  await FileSystem.makeDirectoryAsync(folder, { intermediates: true }).catch(() => {});
  const safeName = String(item?.name || 'file').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80) || 'file';
  const dest = `${folder}${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`;
  try {
    await FileSystem.copyAsync({ from: uri, to: dest });
    return { uri: dest, temp: true };
  } catch (copyErr) {
    if (uri.startsWith('content://') && FileSystem.StorageAccessFramework?.readAsStringAsync) {
      const base64 = await FileSystem.StorageAccessFramework.readAsStringAsync(uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      await FileSystem.writeAsStringAsync(dest, base64, {
        encoding: FileSystem.EncodingType.Base64,
      });
      return { uri: dest, temp: true };
    }
    throw copyErr;
  }
}

export const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'csv', 'json', 'log', 'xml', 'html', 'htm', 'ini', 'yaml', 'yml', 'rtf',
]);

export function isTextFile(item) {
  const ext = String(item?.name || '').split('.').pop().toLowerCase();
  return TEXT_EXTENSIONS.has(ext);
}

export function formatDate(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}
