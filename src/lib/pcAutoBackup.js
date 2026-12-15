import { Platform } from 'react-native';
import {
  getPermissionInfo,
  loadFolders,
  scanFolders,
  scanMediaLibrary,
  loadHidden,
} from './phoneFiles';
import { autoBackup, loadConnection } from './pcBackup';

// Runs when the app opens in the foreground. It reads the same media and
// folder files as PC Claude Storage and sends only new files to the PC.
export async function runAutoBackup({ onProgress } = {}) {
  if (Platform.OS === 'web') return { skipped: true, reason: 'unsupported' };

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
  const items = [...mediaItems, ...(folderRes.items || [])].filter((item) => !hideSet.has(item.key));
  if (!items.length) return { skipped: true, reason: 'no-files' };

  return autoBackup({ items, connection, onProgress });
}
