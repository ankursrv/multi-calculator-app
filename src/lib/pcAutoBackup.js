import { Platform } from 'react-native';
import {
  dedupePhoneItems,
  getPermissionInfo,
  loadFolders,
  scanFolders,
  scanMediaLibrary,
  loadHidden,
} from './phoneFiles';
import { autoBackup, loadBackupPrefs, loadConnection } from './pcBackup';

// Runs when the app opens in the foreground or via scheduled background task.
// Sends only new files to the connected PC.
export async function runAutoBackup({ onProgress, background = false } = {}) {
  if (Platform.OS === 'web') return { skipped: true, reason: 'unsupported' };

  const prefs = await loadBackupPrefs();
  if (!prefs.autoBackupEnabled) return { skipped: true, reason: 'disabled' };
  if (background && !prefs.backgroundSyncEnabled) return { skipped: true, reason: 'bg-disabled' };

  const connection = await loadConnection();
  if (!connection) return { skipped: true, reason: 'no-connection' };

  const permission = await getPermissionInfo();
  const folders = await loadFolders();
  const folderRes = await scanFolders(folders);

  let mediaItems = [];
  if (permission.granted) {
    const mediaRes = await scanMediaLibrary();
    if (mediaRes.ok) mediaItems = mediaRes.items;
  }

  const hidden = await loadHidden();
  const hideSet = new Set(hidden);
  let items = dedupePhoneItems([...mediaItems, ...(folderRes.items || [])]).filter((item) => !hideSet.has(item.key));

  if (!prefs.includeVideosInAuto) {
    items = items.filter((item) => item.category !== 'video' && item.type !== 'video');
  }

  if (!items.length) return { skipped: true, reason: 'no-files' };

  return autoBackup({ items, connection, onProgress });
}
