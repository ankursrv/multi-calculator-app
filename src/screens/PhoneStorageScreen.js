import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  FlatList,
  Image,
  ActivityIndicator,
  ScrollView,
  Modal,
  Platform,
  Alert,
  Linking,
  AppState,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { WebView } from 'react-native-webview';
import ScreenHeader from '../components/ScreenHeader';
import PcBackupModal from '../components/PcBackupModal';
import { Colors } from '../theme/colors';
import { HIT_SLOP } from '../theme/touch';
import {
  authHeaders,
  connectDesktop,
  deletePcFile,
  downloadPcFileToCache,
  fetchPcFiles,
  isItemBackedUp,
  itemSignature,
  loadConnection,
  loadDeviceName,
  loadDoneMap,
  pcDownloadUrl,
  saveConnection,
  saveDoneMap,
  uploadItem,
} from '../lib/pcBackup';
import {
  FILE_CATEGORIES,
  supported,
  getPermissionInfo,
  askPermission,
  selectMorePhotos,
  scanMediaLibrary,
  loadFolders,
  pickFolder,
  removeFolder,
  scanFolders,
  pickFromGallery,
  pickDocuments,
  loadHidden,
  hideItem,
  clearHidden,
  countByCategory,
  filterByCategory,
  isVisual,
  isTextFile,
  isPdfFile,
  getReadableUri,
  prettySize,
  formatDate,
} from '../lib/phoneFiles';

const NUM_COLUMNS = 3;

function buildPdfHtml(base64) {
  return `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=5">
<style>
  html, body { margin: 0; padding: 0; background: #020617; }
  #pages { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 8px; }
  canvas { width: 100%; height: auto; background: #ffffff; border-radius: 4px; }
  #msg { color: #94A3B8; font-family: sans-serif; font-size: 14px; padding: 28px 16px; text-align: center; }
</style>
<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
</head>
<body>
<div id="msg">Loading PDF...</div>
<div id="pages"></div>
<script>
(function () {
  var msg = document.getElementById('msg');
  if (!window.pdfjsLib) {
    msg.textContent = 'Offline PDF preview unavailable. Use Open / Share below.';
    return;
  }
  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  } catch (e) {}
  var raw = '${base64}';
  function toBytes(b64) {
    var bin = atob(b64);
    var len = bin.length;
    var bytes = new Uint8Array(len);
    for (var i = 0; i < len; i += 1) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  var pagesEl = document.getElementById('pages');
  pdfjsLib.getDocument({ data: toBytes(raw) }).promise.then(function (doc) {
    msg.style.display = 'none';
    var chain = Promise.resolve();
    for (var n = 1; n <= doc.numPages; n += 1) {
      (function (num) {
        chain = chain.then(function () {
          return doc.getPage(num).then(function (page) {
            var base = page.getViewport({ scale: 1 });
            var dpr = window.devicePixelRatio || 1;
            var targetWidth = (window.innerWidth - 16) * dpr;
            var viewport = page.getViewport({ scale: targetWidth / base.width });
            var canvas = document.createElement('canvas');
            canvas.width = Math.floor(viewport.width);
            canvas.height = Math.floor(viewport.height);
            pagesEl.appendChild(canvas);
            return page.render({ canvasContext: canvas.getContext('2d'), viewport: viewport }).promise;
          });
        });
      })(n);
    }
    return chain;
  }).catch(function () {
    msg.style.display = 'block';
    msg.textContent = 'This PDF could not be shown.';
  });
})();
</script>
</body>
</html>`;
}

function iconForCategory(category) {
  switch (category) {
    case 'pdf':
      return 'file-pdf-box';
    case 'doc':
      return 'file-word-box';
    case 'text':
      return 'file-document-outline';
    case 'audio':
      return 'music-note';
    case 'archive':
      return 'package-variant';
    case 'video':
      return 'video';
    default:
      return 'file-outline';
  }
}

function colorForCategory(category) {
  if (category === 'pdf') return '#F87171';
  if (category === 'video') return '#7DD3FC';
  return '#94A3B8';
}

function isImageName(name) {
  const ext = String(name || '').split('.').pop().toLowerCase();
  return ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'heic'].includes(ext);
}

function Tile({ item, size, backedUp, imageHeaders, onPress, onLongPress }) {
  const visual = isVisual(item);
  const canShowImg = visual && item.uri && (item.source !== 'pc' || isImageName(item.name));
  const source = canShowImg
    ? imageHeaders
      ? { uri: item.uri, headers: imageHeaders }
      : { uri: item.uri }
    : null;

  return (
    <TouchableOpacity
      style={[styles.tile, { width: size, height: size }]}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={item.name}
    >
      {source ? (
        <Image source={source} style={styles.tileImage} resizeMode="cover" />
      ) : (
        <View style={styles.tileIconWrap}>
          <MaterialCommunityIcons
            name={iconForCategory(item.category)}
            size={28}
            color={colorForCategory(item.category)}
          />
          <Text style={styles.tileName} numberOfLines={2}>
            {item.name}
          </Text>
        </View>
      )}

      {item.category === 'video' ? (
        <View style={styles.videoBadge}>
          <Ionicons name="play" size={10} color="#FFFFFF" />
          {item.duration ? <Text style={styles.videoBadgeText}>{item.duration}</Text> : null}
        </View>
      ) : null}

      {backedUp ? (
        <View style={styles.syncedBadge}>
          <Ionicons name="cloud-done" size={11} color="#06281E" />
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

export default function PhoneStorageScreen({ onBack }) {
  const [activeTab, setActiveTab] = useState('phone'); // 'phone' | 'drive'
  const [permission, setPermission] = useState(null);
  const [items, setItems] = useState([]);
  const [picked, setPicked] = useState([]);
  const [folders, setFolders] = useState([]);
  const [staleFolders, setStaleFolders] = useState([]);
  const [hidden, setHidden] = useState([]);
  const [category, setCategory] = useState('all');
  const [folderFilter, setFolderFilter] = useState(null);
  const [loading, setLoading] = useState(supported);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewText, setPreviewText] = useState('');
  const [previewTextLoading, setPreviewTextLoading] = useState(false);
  const [previewTextError, setPreviewTextError] = useState('');
  const [previewPdfBase64, setPreviewPdfBase64] = useState('');
  const [previewPdfLoading, setPreviewPdfLoading] = useState(false);
  const [previewPdfError, setPreviewPdfError] = useState('');
  const [previewActionBusy, setPreviewActionBusy] = useState(false);

  const [pcStatus, setPcStatus] = useState({ state: 'checking', hostName: '', url: '' });
  const [savedConn, setSavedConn] = useState(null);
  const [doneMap, setDoneMap] = useState({});
  const [gridWidth, setGridWidth] = useState(0);
  const [backupOpen, setBackupOpen] = useState(false);
  const [permDismissed, setPermDismissed] = useState(false);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // PC Drive browser state
  const [driveFiles, setDriveFiles] = useState([]);
  const [driveDevices, setDriveDevices] = useState([]);
  const [driveDevice, setDriveDevice] = useState('');
  const [driveTotal, setDriveTotal] = useState(0);
  const [driveBytes, setDriveBytes] = useState(0);
  const [driveQuery, setDriveQuery] = useState('');
  const [driveCat, setDriveCat] = useState('all');
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveError, setDriveError] = useState('');

  const mountedRef = useRef(true);
  const previewTokenRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshSyncState = useCallback(async () => {
    const [conn, done] = await Promise.all([loadConnection(), loadDoneMap()]);
    if (!mountedRef.current) return;
    setSavedConn(conn);
    setDoneMap(done || {});
  }, []);

  const scan = useCallback(async () => {
    setError('');
    const perm = await getPermissionInfo();
    if (mountedRef.current) setPermission(perm);

    const savedFolders = await loadFolders();
    if (mountedRef.current) setFolders(savedFolders);

    const folderRes = await scanFolders(savedFolders);
    if (mountedRef.current) setStaleFolders(folderRes.stale || []);

    let mediaItems = [];
    if (perm.granted) {
      const mediaRes = await scanMediaLibrary();
      if (mediaRes.ok) {
        mediaItems = mediaRes.items;
      } else if (mediaRes.reason === 'denied') {
        if (mountedRef.current) setError('Photo access is off. Open settings and allow Photos access.');
      } else if (mediaRes.reason !== 'expoGo') {
        if (mountedRef.current) setError('Files could not be read. Try again.');
      }
    }

    if (!mountedRef.current) return;
    setItems([...mediaItems, ...(folderRes.items || [])]);
    setLoading(false);
  }, []);

  const checkPc = useCallback(async () => {
    const saved = await loadConnection();
    if (!saved) {
      if (mountedRef.current) {
        setSavedConn(null);
        setPcStatus({ state: 'none', hostName: '', url: '' });
      }
      return;
    }
    if (mountedRef.current) {
      setSavedConn(saved);
      setPcStatus((prev) =>
        prev.state === 'online' && prev.url === saved.url
          ? prev
          : { state: 'checking', hostName: saved.hostName || 'PC', url: saved.url }
      );
    }
    try {
      const live = await connectDesktop(saved, { timeoutMs: 3500 });
      await saveConnection(live);
      if (mountedRef.current) {
        setSavedConn(live);
        setPcStatus({
          state: 'online',
          hostName: live.hostName || saved.hostName || 'PC',
          url: live.url,
        });
      }
    } catch {
      if (mountedRef.current) {
        setPcStatus({ state: 'offline', hostName: saved.hostName || 'PC', url: saved.url });
      }
    }
  }, []);

  const loadDriveFiles = useCallback(
    async (connOverride, qVal = driveQuery, catVal = driveCat, devVal = driveDevice) => {
      const conn = connOverride || savedConn;
      if (!conn || !conn.url) {
        setDriveFiles([]);
        setDriveDevices([]);
        setDriveTotal(0);
        setDriveBytes(0);
        setDriveError('Connect your PC first to browse backed-up files.');
        return;
      }
      setDriveLoading(true);
      setDriveError('');
      try {
        const res = await fetchPcFiles(conn, { q: qVal, category: catVal, device: devVal, limit: 240 });
        if (!mountedRef.current) return;
        const mapped = (res.files || []).map((f) => ({
          ...f,
          key: `pc-${f.path}`,
          source: 'pc',
          uri: pcDownloadUrl(conn, f.path),
          album: [f.device, f.sub].filter(Boolean).join(' / ') || 'PC',
        }));
        setDriveFiles(mapped);
        setDriveDevices(Array.isArray(res.devices) ? res.devices : []);
        setDriveTotal(res.total || mapped.length);
        setDriveBytes(res.totalBytes || 0);
      } catch (err) {
        if (mountedRef.current) {
          setDriveError(err?.message || 'Could not load PC Drive files.');
        }
      } finally {
        if (mountedRef.current) setDriveLoading(false);
      }
    },
    [savedConn, driveQuery, driveCat, driveDevice]
  );

  useEffect(() => {
    if (!supported()) return undefined;
    const timer = setTimeout(() => {
      scan();
      refreshSyncState();
    }, 0);
    return () => clearTimeout(timer);
  }, [scan, refreshSyncState]);

  useEffect(() => {
    if (!supported()) return undefined;
    loadHidden().then((list) => {
      if (mountedRef.current) setHidden(list);
    });
    const pcTimer = setTimeout(() => {
      checkPc();
    }, 0);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        scan();
        checkPc();
        refreshSyncState();
      }
    });
    return () => {
      clearTimeout(pcTimer);
      sub.remove();
    };
  }, [scan, checkPc, refreshSyncState]);

  // Drive files load when switching to the PC Drive tab or refreshing.

  const pdfHtml = useMemo(
    () => (previewPdfBase64 ? buildPdfHtml(previewPdfBase64) : ''),
    [previewPdfBase64]
  );
  const pdfPreviewOpen = !!(preview && isPdfFile(preview));

  const openPreviewModal = (item) => {
    const token = previewTokenRef.current + 1;
    previewTokenRef.current = token;
    setPreview(item);
    setPreviewPdfBase64('');
    setPreviewPdfError('');
    setPreviewPdfLoading(false);

    if (item && isPdfFile(item)) {
      setPreviewText('');
      setPreviewTextLoading(false);
      setPreviewTextError('');
      setPreviewPdfLoading(true);
      let tempUri = '';
      (async () => {
        try {
          let readUri = '';
          if (item.source === 'pc') {
            readUri = await downloadPcFileToCache(savedConn, item);
            tempUri = readUri;
          } else {
            const readable = await getReadableUri(item);
            tempUri = readable.temp ? readable.uri : '';
            readUri = readable.uri;
          }
          const base64 = await FileSystem.readAsStringAsync(readUri, {
            encoding: FileSystem.EncodingType.Base64,
          });
          if (!base64) throw new Error('empty');
          if (mountedRef.current && previewTokenRef.current === token) setPreviewPdfBase64(base64);
        } catch {
          if (mountedRef.current && previewTokenRef.current === token) {
            setPreviewPdfError('This PDF could not be previewed.');
          }
        } finally {
          if (tempUri) FileSystem.deleteAsync(tempUri, { idempotent: true }).catch(() => {});
          if (mountedRef.current && previewTokenRef.current === token) setPreviewPdfLoading(false);
        }
      })();
    } else if (item && isTextFile(item)) {
      setPreviewTextLoading(true);
      setPreviewText('');
      setPreviewTextError('');
      (async () => {
        let tempUri = '';
        try {
          let readUri = item.uri;
          if (item.source === 'pc') {
            readUri = await downloadPcFileToCache(savedConn, item);
            tempUri = readUri;
          }
          const content = await FileSystem.readAsStringAsync(readUri, {
            encoding: FileSystem.EncodingType.UTF8,
          });
          if (mountedRef.current && previewTokenRef.current === token) setPreviewText(content);
        } catch {
          if (mountedRef.current && previewTokenRef.current === token) {
            setPreviewTextError('File content could not be read.');
          }
        } finally {
          if (tempUri) FileSystem.deleteAsync(tempUri, { idempotent: true }).catch(() => {});
          if (mountedRef.current && previewTokenRef.current === token) setPreviewTextLoading(false);
        }
      })();
    } else {
      setPreviewText('');
      setPreviewTextLoading(false);
      setPreviewTextError('');
    }
  };

  const closePreview = useCallback(() => {
    setPreview(null);
    setPreviewText('');
    setPreviewTextLoading(false);
    setPreviewTextError('');
    setPreviewPdfBase64('');
    setPreviewPdfLoading(false);
    setPreviewPdfError('');
  }, []);

  const onSharePreview = async (item) => {
    if (!item || previewActionBusy) return;
    setPreviewActionBusy(true);
    let tempUri = '';
    try {
      let shareUri = '';
      if (item.source === 'pc') {
        shareUri = await downloadPcFileToCache(savedConn, item);
        tempUri = shareUri;
      } else {
        const readable = await getReadableUri(item);
        shareUri = readable.uri;
        tempUri = readable.temp ? readable.uri : '';
      }
      await Sharing.shareAsync(shareUri);
    } catch (err) {
      Alert.alert('Could not open file', err?.message || 'Try again.');
    } finally {
      if (tempUri) FileSystem.deleteAsync(tempUri, { idempotent: true }).catch(() => {});
      if (mountedRef.current) setPreviewActionBusy(false);
    }
  };

  const onBackupSingle = async (item) => {
    if (!item || previewActionBusy) return;
    if (!savedConn || pcStatus.state !== 'online') {
      setBackupOpen(true);
      return;
    }
    setPreviewActionBusy(true);
    try {
      const activeDevice = await loadDeviceName();
      const res = await uploadItem(savedConn, savedConn.pairCode, item, activeDevice);
      const nextDone = { ...doneMap, [itemSignature(item, savedConn)]: Date.now() };
      await saveDoneMap(nextDone);
      if (mountedRef.current) setDoneMap(nextDone);
      Alert.alert('Backed up', res?.skipped ? 'Already saved on PC.' : 'Saved to your PC.');
    } catch (err) {
      Alert.alert('Backup failed', err?.message || 'Could not upload to PC.');
    } finally {
      if (mountedRef.current) setPreviewActionBusy(false);
    }
  };

  const onDeletePcPreview = (item) => {
    if (!item || item.source !== 'pc') return;
    Alert.alert('Move to PC Trash?', `${item.name}\nFile will move to .Trash inside your PC backup folder.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deletePcFile(savedConn, item.path);
            closePreview();
            loadDriveFiles();
          } catch (err) {
            Alert.alert('Failed', err?.message || 'Could not remove file from PC.');
          }
        },
      },
    ]);
  };

  const onOpenSettings = () => {
    Linking.openSettings().catch(() => setError('Settings did not open. Open phone settings and allow Photos access.'));
  };

  const onGrantPhotos = async () => {
    setBusy(true);
    const res = await askPermission();
    setBusy(false);
    if (mountedRef.current) setPermission(res);
    if (res.granted) {
      setLoading(true);
      await scan();
    } else if (res.canAskAgain === false && res.status !== 'expo-go') {
      onOpenSettings();
    }
  };

  const onSelectMore = async () => {
    setBusy(true);
    const res = await selectMorePhotos();
    setBusy(false);
    if (res.ok) {
      setLoading(true);
      await scan();
    } else {
      onPickGallery();
    }
  };

  const onPickGallery = async () => {
    setBusy(true);
    const res = await pickFromGallery();
    setBusy(false);
    if (res.ok) {
      setPicked((prev) => {
        const seen = new Set(prev.map((i) => i.key));
        return [...res.items.filter((i) => !seen.has(i.key)), ...prev];
      });
    } else if (res.reason && res.reason !== 'cancelled') {
      setError('Gallery did not open. Try again.');
    }
  };

  const onPickDocuments = async () => {
    setBusy(true);
    const res = await pickDocuments();
    setBusy(false);
    if (res.ok) {
      setPicked((prev) => {
        const seen = new Set(prev.map((i) => i.key));
        return [...res.items.filter((i) => !seen.has(i.key)), ...prev];
      });
    } else if (res.reason && res.reason !== 'cancelled') {
      setError('Files could not be picked. Try again.');
    }
  };

  const onAddFolder = async () => {
    setBusy(true);
    const res = await pickFolder();
    setBusy(false);
    if (res.ok) {
      setLoading(true);
      await scan();
    } else if (res.reason && res.reason !== 'cancelled') {
      setError('Folder could not be added. Choose a folder such as Download or DCIM.');
    }
  };

  const onRemoveFolder = (folder) => {
    Alert.alert('Remove folder?', `${folder.name}\nFiles stay on your phone. They only leave this list.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          const next = await removeFolder(folder.uri);
          if (mountedRef.current) {
            setFolders(next);
            if (folderFilter === folder.uri) setFolderFilter(null);
          }
          setLoading(true);
          scan();
        },
      },
    ]);
  };

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([scan(), checkPc(), refreshSyncState()]);
      if (activeTab === 'drive') await loadDriveFiles();
    } finally {
      if (mountedRef.current) setRefreshing(false);
    }
  };

  const removeItem = useCallback(
    async (item) => {
      if (!item) return;
      if (item.source === 'picked') {
        setPicked((prev) => prev.filter((i) => i.key !== item.key));
      } else {
        setHidden((prev) => (prev.includes(item.key) ? prev : [item.key, ...prev]));
        await hideItem(item.key);
      }
      closePreview();
    },
    [closePreview]
  );

  const askRemoveItem = (item) => {
    if (item?.source === 'pc') {
      onDeletePcPreview(item);
      return;
    }
    Alert.alert('Remove file?', `${item.name}\nThe file stays on your phone. It only leaves this list.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => removeItem(item) },
    ]);
  };

  const onRestore = async () => {
    const next = await clearHidden();
    if (mountedRef.current) setHidden(next);
  };

  const allItems = useMemo(() => {
    const hideSet = new Set(hidden);
    return [...picked, ...items].filter((item) => !hideSet.has(item.key));
  }, [picked, items, hidden]);

  const pendingCount = useMemo(() => {
    if (!savedConn) return allItems.length;
    return allItems.filter((item) => !isItemBackedUp(item, savedConn, doneMap)).length;
  }, [allItems, savedConn, doneMap]);

  const syncedCount = allItems.length - pendingCount;

  const counts = useMemo(() => countByCategory(allItems), [allItems]);
  const visible = useMemo(() => {
    let list =
      category === 'pending'
        ? allItems.filter((item) => !savedConn || !isItemBackedUp(item, savedConn, doneMap))
        : filterByCategory(allItems, category);
    if (folderFilter) list = list.filter((item) => item.folderUri === folderFilter);
    return list;
  }, [allItems, category, folderFilter, savedConn, doneMap]);

  const folderCounts = useMemo(() => {
    const map = {};
    allItems.forEach((item) => {
      if (item.folderUri) map[item.folderUri] = (map[item.folderUri] || 0) + 1;
    });
    return map;
  }, [allItems]);

  const driveHeaders = useMemo(() => (savedConn ? authHeaders(savedConn) : null), [savedConn]);
  const tileSize = gridWidth > 0 ? (gridWidth - 8 * 2 - 8 * (NUM_COLUMNS - 1)) / NUM_COLUMNS : 0;
  const limited = !!(permission && permission.granted && permission.limited);
  const expoGo = !!(permission && permission.status === 'expo-go');

  if (!supported()) {
    return (
      <View style={styles.container}>
        <ScreenHeader
          title="PC Cloud Storage"
          subtitle="Phone ki files"
          icon="folder-multiple"
          theme="blue"
          showDrawer={false}
          onBack={onBack}
        />
        <View style={styles.centerBox}>
          <MaterialCommunityIcons name="cellphone-off" size={42} color="#475569" />
          <Text style={styles.centerTitle}>Sirf phone par</Text>
          <Text style={styles.centerText}>
            Ye screen phone app me chalti hai. Browser me phone ki files nahi padhi ja sakti.
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScreenHeader
        title="PC Cloud Storage"
        subtitle={savedConn ? `${syncedCount}/${allItems.length} synced to PC` : 'Photos · Videos · Docs · PDF'}
        icon="folder-multiple"
        theme="blue"
        showDrawer={false}
        onBack={onBack}
      />

      {/* PC Connection & Backup Bar */}
      <View
        style={[
          styles.backupBar,
          pcStatus.state === 'online' && styles.backupBarOnline,
          pcStatus.state === 'offline' && styles.backupBarOffline,
        ]}
      >
        <View
          style={[
            styles.backupBarIcon,
            pcStatus.state === 'online' && styles.backupBarIconOnline,
          ]}
        >
          <Ionicons
            name={
              pcStatus.state === 'online'
                ? 'cloud-done'
                : pcStatus.state === 'offline'
                  ? 'cloud-offline'
                  : 'cloud-upload-outline'
            }
            size={18}
            color={pcStatus.state === 'online' ? '#34D399' : '#7DD3FC'}
          />
        </View>
        <View style={styles.backupBarText}>
          <View style={styles.statusLine}>
            <View
              style={[
                styles.statusDot,
                pcStatus.state === 'online' && styles.statusDotOnline,
                pcStatus.state === 'offline' && styles.statusDotOffline,
              ]}
            />
            <Text style={styles.backupBarTitle} numberOfLines={1}>
              {pcStatus.state === 'online'
                ? `Connected to ${pcStatus.hostName}`
                : pcStatus.state === 'offline'
                  ? `${pcStatus.hostName} is offline`
                  : pcStatus.state === 'checking'
                    ? 'Checking PC connection...'
                    : 'Backup to PC'}
            </Text>
          </View>
          <Text style={styles.backupBarHint} numberOfLines={1}>
            {pcStatus.state === 'online'
              ? pendingCount === 0
                ? 'All files backed up · Tap to manage'
                : `${pendingCount} files waiting · ${pcStatus.url}`
              : pcStatus.state === 'offline'
                ? 'Open PC Cloud Backup on your PC.'
                : pcStatus.state === 'checking'
                  ? 'Looking for your saved PC...'
                  : 'Scan QR or enter PC address to start.'}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.backupBarBtn}
          onPress={() => setBackupOpen(true)}
          activeOpacity={0.85}
        >
          <Ionicons name="cloud-upload-outline" size={15} color="#0B1220" />
          <Text style={styles.backupBarBtnText}>
            {pcStatus.state === 'online' ? 'Backup' : 'Connect'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Top Switch: Phone Files vs PC Drive */}
      <View style={styles.modeSwitch}>
        <TouchableOpacity
          style={[styles.modeBtn, activeTab === 'phone' && styles.modeBtnActive]}
          onPress={() => setActiveTab('phone')}
          activeOpacity={0.85}
        >
          <Ionicons name="phone-portrait-outline" size={14} color={activeTab === 'phone' ? '#0B1220' : '#94A3B8'} />
          <Text style={[styles.modeText, activeTab === 'phone' && styles.modeTextActive]}>
            Phone Files ({allItems.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.modeBtn, activeTab === 'drive' && styles.modeBtnActive]}
          onPress={() => {
            setActiveTab('drive');
            loadDriveFiles();
          }}
          activeOpacity={0.85}
        >
          <Ionicons name="desktop-outline" size={14} color={activeTab === 'drive' ? '#0B1220' : '#94A3B8'} />
          <Text style={[styles.modeText, activeTab === 'drive' && styles.modeTextActive]}>
            PC Drive {driveTotal > 0 ? `(${driveTotal})` : ''}
          </Text>
        </TouchableOpacity>
      </View>

      {activeTab === 'phone' ? (
        <>
          {!permDismissed && permission && (limited || expoGo) ? (
            <View style={styles.permissionBox}>
              <MaterialCommunityIcons name="information-outline" size={22} color="#7DD3FC" />
              <View style={styles.permissionBody}>
                <Text style={styles.permissionTitle}>{limited ? 'Limited photo access' : 'Expo Go mode'}</Text>
                <Text style={styles.permissionText}>
                  {limited
                    ? 'Only selected photos are visible. Tap below to select more.'
                    : 'Use Add Folder / Files below to pick photos, PDFs or folders.'}
                </Text>
                <View style={styles.permissionActions}>
                  <TouchableOpacity
                    style={styles.grantBtn}
                    onPress={limited ? onSelectMore : onPickGallery}
                    activeOpacity={0.85}
                    disabled={busy}
                  >
                    <Text style={styles.grantBtnText}>{limited ? 'Select more photos' : 'Pick photos'}</Text>
                  </TouchableOpacity>
                </View>
              </View>
              <TouchableOpacity onPress={() => setPermDismissed(true)} hitSlop={HIT_SLOP} activeOpacity={0.7}>
                <Ionicons name="close" size={16} color="#94A3B8" />
              </TouchableOpacity>
            </View>
          ) : !permDismissed && permission && !permission.granted ? (
            <View style={styles.permissionBox}>
              <MaterialCommunityIcons name="shield-key-outline" size={22} color="#7DD3FC" />
              <View style={styles.permissionBody}>
                <Text style={styles.permissionTitle}>Allow Photos access</Text>
                <Text style={styles.permissionText}>
                  Allow Photos &amp; Videos to auto-sync your gallery, screenshots and WhatsApp media.
                </Text>
                <View style={styles.permissionActions}>
                  <TouchableOpacity
                    style={styles.grantBtn}
                    onPress={permission.canAskAgain ? onGrantPhotos : onOpenSettings}
                    activeOpacity={0.85}
                    disabled={busy}
                  >
                    <Text style={styles.grantBtnText}>
                      {permission.canAskAgain ? 'Allow Access' : 'Open Settings'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
              <TouchableOpacity onPress={() => setPermDismissed(true)} hitSlop={HIT_SLOP} activeOpacity={0.7}>
                <Ionicons name="close" size={16} color="#94A3B8" />
              </TouchableOpacity>
            </View>
          ) : null}

          {error ? (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle-outline" size={16} color="#FCA5A5" />
              <Text style={styles.errorText}>{error}</Text>
              <TouchableOpacity onPress={() => setError('')} hitSlop={HIT_SLOP} activeOpacity={0.8}>
                <Ionicons name="close" size={15} color="#FCA5A5" />
              </TouchableOpacity>
            </View>
          ) : null}

          <View style={styles.foldersBox}>
            <View style={styles.foldersHead}>
              <Text style={styles.sectionTitle}>Folders &amp; Files</Text>
              <TouchableOpacity
                onPress={() => setAddMenuOpen(true)}
                style={styles.addFolderBtn}
                activeOpacity={0.8}
                hitSlop={HIT_SLOP}
                disabled={busy}
              >
                <Ionicons name="add" size={15} color="#7DD3FC" />
                <Text style={styles.addFolderText}>Add Folder / Files</Text>
              </TouchableOpacity>
            </View>

            {folders.length === 0 ? (
              <Text style={styles.folderHint}>
                Add Download, Documents or WhatsApp folders to see PDF, doc and text files.
              </Text>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.chipScroll}
                contentContainerStyle={styles.folderChips}
              >
                {folders.map((f) => {
                  const n = folderCounts[f.uri] || 0;
                  const active = folderFilter === f.uri;
                  return (
                    <TouchableOpacity
                      key={f.uri}
                      style={[styles.folderChip, active && styles.folderChipActive]}
                      onPress={() => setFolderFilter((prev) => (prev === f.uri ? null : f.uri))}
                      activeOpacity={0.85}
                    >
                      <MaterialCommunityIcons name="folder" size={13} color={active ? '#0B1220' : '#7DD3FC'} />
                      <Text style={[styles.folderChipText, active && styles.folderChipTextActive]} numberOfLines={1}>
                        {f.name}
                      </Text>
                      <Text style={[styles.folderChipCount, active && styles.folderChipCountActive]}>{n}</Text>
                      <TouchableOpacity
                        onPress={(e) => {
                          e?.stopPropagation?.();
                          onRemoveFolder(f);
                        }}
                        hitSlop={HIT_SLOP}
                        activeOpacity={0.7}
                      >
                        <Ionicons name="close" size={13} color={active ? '#0B1220' : '#94A3B8'} />
                      </TouchableOpacity>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            {staleFolders.length > 0 ? (
              <Text style={styles.staleText}>Some folders lost access. Add them again.</Text>
            ) : null}
            {hidden.length > 0 ? (
              <TouchableOpacity onPress={onRestore} activeOpacity={0.8} style={styles.restoreRow} hitSlop={HIT_SLOP}>
                <Ionicons name="refresh" size={12} color="#7DD3FC" />
                <Text style={styles.restoreText}>{hidden.length} removed · Restore</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipScroll}
            contentContainerStyle={styles.catRow}
          >
            {savedConn && pendingCount > 0 ? (
              <TouchableOpacity
                style={[styles.catChip, category === 'pending' && styles.catChipActive]}
                onPress={() => setCategory(category === 'pending' ? 'all' : 'pending')}
                activeOpacity={0.85}
              >
                <Text style={[styles.catChipText, category === 'pending' && styles.catChipTextActive]}>
                  Not Backed Up
                </Text>
                <Text style={[styles.catChipCount, category === 'pending' && styles.catChipCountActive]}>
                  {pendingCount}
                </Text>
              </TouchableOpacity>
            ) : null}
            {FILE_CATEGORIES.map((cat) => {
              const active = cat.id === category;
              const n = counts[cat.id] || 0;
              if (cat.id !== 'all' && n === 0) return null;
              return (
                <TouchableOpacity
                  key={cat.id}
                  style={[styles.catChip, active && styles.catChipActive]}
                  onPress={() => setCategory(cat.id)}
                  activeOpacity={0.85}
                >
                  <Text style={[styles.catChipText, active && styles.catChipTextActive]}>{cat.label}</Text>
                  <Text style={[styles.catChipCount, active && styles.catChipCountActive]}>{n}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator color="#38BDF8" />
              <Text style={styles.centerText}>Reading files...</Text>
            </View>
          ) : (
            <FlatList
              data={visible}
              keyExtractor={(item) => item.key}
              numColumns={NUM_COLUMNS}
              contentContainerStyle={styles.grid}
              columnWrapperStyle={styles.gridRow}
              onLayout={(e) => setGridWidth(e.nativeEvent.layout.width)}
              initialNumToRender={24}
              windowSize={7}
              removeClippedSubviews={Platform.OS === 'android'}
              refreshing={refreshing}
              onRefresh={onRefresh}
              ListEmptyComponent={
                <View style={styles.centerBox}>
                  <MaterialCommunityIcons name="folder-open-outline" size={40} color="#475569" />
                  <Text style={styles.centerTitle}>No files here</Text>
                  <Text style={styles.centerText}>
                    {category === 'pending'
                      ? 'All visible files are already backed up to your PC.'
                      : 'Add a folder or allow Photos permission to see files.'}
                  </Text>
                </View>
              }
              renderItem={({ item }) =>
                tileSize > 0 ? (
                  <Tile
                    item={item}
                    size={tileSize}
                    backedUp={savedConn ? isItemBackedUp(item, savedConn, doneMap) : false}
                    onPress={() => openPreviewModal(item)}
                    onLongPress={() => askRemoveItem(item)}
                  />
                ) : null
              }
            />
          )}
        </>
      ) : (
        /* PC DRIVE TWO-WAY BROWSER */
        <View style={{ flex: 1 }}>
          <View style={styles.driveSearchRow}>
            <TextInput
              style={styles.driveSearchInput}
              value={driveQuery}
              onChangeText={setDriveQuery}
              onSubmitEditing={() => loadDriveFiles(savedConn, driveQuery, driveCat, driveDevice)}
              placeholder="Search files stored on PC..."
              placeholderTextColor="#64748B"
              returnKeyType="search"
            />
            <TouchableOpacity
              style={styles.driveSearchBtn}
              onPress={() => loadDriveFiles(savedConn, driveQuery, driveCat, driveDevice)}
            >
              <Ionicons name="search" size={17} color="#0B1220" />
            </TouchableOpacity>
          </View>

          {driveDevices.length > 1 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.chipScroll}
              contentContainerStyle={styles.catRow}
            >
              {['', ...driveDevices].map((dev) => {
                const active = driveDevice === dev;
                return (
                  <TouchableOpacity
                    key={dev || 'all-phones'}
                    style={[styles.catChip, active && styles.catChipActive]}
                    onPress={() => {
                      setDriveDevice(dev);
                      loadDriveFiles(savedConn, driveQuery, driveCat, dev);
                    }}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="phone-portrait-outline" size={12} color={active ? '#0B1220' : '#94A3B8'} />
                    <Text style={[styles.catChipText, active && styles.catChipTextActive]}>
                      {dev || 'All Phones'}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : null}

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipScroll}
            contentContainerStyle={styles.catRow}
          >
            {FILE_CATEGORIES.map((cat) => {
              const active = cat.id === driveCat;
              return (
                <TouchableOpacity
                  key={cat.id}
                  style={[styles.catChip, active && styles.catChipActive]}
                  onPress={() => {
                    setDriveCat(cat.id);
                    loadDriveFiles(savedConn, driveQuery, cat.id, driveDevice);
                  }}
                  activeOpacity={0.85}
                >
                  <Text style={[styles.catChipText, active && styles.catChipTextActive]}>{cat.label}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {driveBytes > 0 ? (
            <Text style={styles.driveMetaText}>
              {driveTotal} files on PC · {prettySize(driveBytes)}
            </Text>
          ) : null}

          {driveLoading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator color="#38BDF8" />
              <Text style={styles.centerText}>Loading PC Drive...</Text>
            </View>
          ) : driveError ? (
            <View style={styles.centerBox}>
              <Ionicons name="cloud-offline-outline" size={38} color="#64748B" />
              <Text style={styles.centerTitle}>PC Drive unavailable</Text>
              <Text style={styles.centerText}>{driveError}</Text>
              <TouchableOpacity style={styles.grantBtn} onPress={() => setBackupOpen(true)}>
                <Text style={styles.grantBtnText}>Connect PC</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <FlatList
              data={driveFiles}
              keyExtractor={(item) => item.key}
              numColumns={NUM_COLUMNS}
              contentContainerStyle={styles.grid}
              columnWrapperStyle={styles.gridRow}
              onLayout={(e) => setGridWidth(e.nativeEvent.layout.width)}
              refreshing={refreshing}
              onRefresh={onRefresh}
              ListEmptyComponent={
                <View style={styles.centerBox}>
                  <MaterialCommunityIcons name="cloud-outline" size={40} color="#475569" />
                  <Text style={styles.centerTitle}>No files on PC Drive</Text>
                  <Text style={styles.centerText}>Back up files from Phone Files tab to browse them here.</Text>
                </View>
              }
              renderItem={({ item }) =>
                tileSize > 0 ? (
                  <Tile
                    item={item}
                    size={tileSize}
                    backedUp
                    imageHeaders={driveHeaders}
                    onPress={() => openPreviewModal(item)}
                    onLongPress={() => onDeletePcPreview(item)}
                  />
                ) : null
              }
            />
          )}
        </View>
      )}

      {/* Preview / details modal */}
      <Modal visible={!!preview} transparent animationType="fade" onRequestClose={closePreview}>
        <View style={styles.modalBackdrop}>
          <SafeAreaView style={[styles.modalCard, pdfPreviewOpen && styles.modalCardFull]} edges={['top', 'bottom']}>
            <View style={styles.modalHead}>
              <Text style={styles.modalTitle} numberOfLines={1}>
                {preview?.name || ''}
              </Text>
              <TouchableOpacity onPress={closePreview} hitSlop={HIT_SLOP} activeOpacity={0.8}>
                <Ionicons name="close" size={22} color="#E2E8F0" />
              </TouchableOpacity>
            </View>

            {pdfPreviewOpen ? (
              <View style={styles.previewPdfBox}>
                {previewPdfLoading ? (
                  <View style={styles.pdfCenter}>
                    <ActivityIndicator color="#38BDF8" />
                    <Text style={styles.previewFileName}>Loading PDF...</Text>
                  </View>
                ) : previewPdfError ? (
                  <View style={styles.pdfCenter}>
                    <MaterialCommunityIcons name="file-pdf-box" size={44} color="#F87171" />
                    <Text style={styles.previewFileName}>{previewPdfError}</Text>
                    <TouchableOpacity
                      style={styles.openBtn}
                      onPress={() => onSharePreview(preview)}
                      disabled={previewActionBusy}
                    >
                      <Ionicons name="open-outline" size={16} color="#0B1220" />
                      <Text style={styles.openBtnText}>Open in PDF App</Text>
                    </TouchableOpacity>
                  </View>
                ) : pdfHtml ? (
                  <WebView
                    originWhitelist={['*']}
                    source={{ html: pdfHtml, baseUrl: 'https://cdnjs.cloudflare.com' }}
                    style={styles.pdfWebView}
                    javaScriptEnabled
                    domStorageEnabled
                    bounces={false}
                    showsVerticalScrollIndicator
                  />
                ) : null}
              </View>
            ) : preview && isVisual(preview) && preview.uri && (preview.source !== 'pc' || isImageName(preview.name)) ? (
              <Image
                source={
                  preview.source === 'pc' && driveHeaders
                    ? { uri: preview.uri, headers: driveHeaders }
                    : { uri: preview.uri }
                }
                style={styles.previewImage}
                resizeMode="contain"
              />
            ) : preview && isTextFile(preview) ? (
              <View style={styles.previewTextBox}>
                {previewTextLoading ? (
                  <ActivityIndicator color="#38BDF8" />
                ) : previewTextError ? (
                  <Text style={styles.previewFileName}>{previewTextError}</Text>
                ) : (
                  <ScrollView style={styles.previewTextScroll}>
                    <Text style={styles.previewText}>{previewText || 'Empty file.'}</Text>
                  </ScrollView>
                )}
              </View>
            ) : (
              <View style={styles.previewFileBox}>
                <MaterialCommunityIcons
                  name={iconForCategory(preview?.category)}
                  size={48}
                  color={colorForCategory(preview?.category)}
                />
                <Text style={styles.previewFileName} numberOfLines={2}>
                  {preview?.name}
                </Text>
              </View>
            )}

            <View style={styles.metaRow}>
              <Text style={styles.metaText}>{preview?.album || preview?.folder || 'Phone'}</Text>
              {preview?.size ? <Text style={styles.metaText}>{prettySize(preview.size)}</Text> : null}
              {preview?.modified ? <Text style={styles.metaText}>{formatDate(preview.modified)}</Text> : null}
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.shareBtn}
                onPress={() => onSharePreview(preview)}
                activeOpacity={0.85}
                disabled={previewActionBusy}
              >
                {previewActionBusy ? (
                  <ActivityIndicator size="small" color="#0B1220" />
                ) : (
                  <>
                    <Ionicons name="share-outline" size={16} color="#0B1220" />
                    <Text style={styles.shareBtnText}>{preview?.source === 'pc' ? 'Save / Share' : 'Share'}</Text>
                  </>
                )}
              </TouchableOpacity>

              {preview?.source !== 'pc' ? (
                <TouchableOpacity
                  style={styles.openBtn}
                  onPress={() => onBackupSingle(preview)}
                  activeOpacity={0.85}
                  disabled={previewActionBusy}
                >
                  <Ionicons name="cloud-upload-outline" size={16} color="#0B1220" />
                  <Text style={styles.openBtnText}>
                    {savedConn && isItemBackedUp(preview, savedConn, doneMap) ? 'Synced' : 'Backup'}
                  </Text>
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity
                style={styles.removeBtn}
                onPress={() => askRemoveItem(preview)}
                activeOpacity={0.85}
                disabled={previewActionBusy}
              >
                <Ionicons name="trash-outline" size={16} color="#FCA5A5" />
                <Text style={styles.removeBtnText}>{preview?.source === 'pc' ? 'Delete' : 'Remove'}</Text>
              </TouchableOpacity>
            </View>
          </SafeAreaView>
        </View>
      </Modal>

      <PcBackupModal
        visible={backupOpen}
        items={allItems}
        onBackupDone={refreshSyncState}
        onClose={() => {
          setBackupOpen(false);
          checkPc();
          refreshSyncState();
        }}
      />

      {/* Add Folder / Files picker modal */}
      <Modal visible={addMenuOpen} transparent animationType="fade" onRequestClose={() => setAddMenuOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.addMenuCard}>
            <View style={styles.modalHead}>
              <Text style={styles.modalTitle}>Add Folder / Files</Text>
              <TouchableOpacity onPress={() => setAddMenuOpen(false)} hitSlop={HIT_SLOP} activeOpacity={0.8}>
                <Ionicons name="close" size={20} color="#E2E8F0" />
              </TouchableOpacity>
            </View>

            {Platform.OS === 'android' ? (
              <TouchableOpacity
                style={styles.addMenuItem}
                activeOpacity={0.85}
                onPress={() => {
                  setAddMenuOpen(false);
                  onAddFolder();
                }}
              >
                <View style={styles.addMenuIcon}>
                  <MaterialCommunityIcons name="folder-plus-outline" size={20} color="#38BDF8" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.addMenuTitle}>Add Folder (Auto-Sync)</Text>
                  <Text style={styles.addMenuDesc}>Download, Documents, WhatsApp ya DCIM folder add karein</Text>
                </View>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              style={styles.addMenuItem}
              activeOpacity={0.85}
              onPress={() => {
                setAddMenuOpen(false);
                onPickDocuments();
              }}
            >
              <View style={styles.addMenuIcon}>
                <MaterialCommunityIcons name="file-plus-outline" size={20} color="#38BDF8" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.addMenuTitle}>Pick Files</Text>
                <Text style={styles.addMenuDesc}>PDF, Word, Excel, ZIP, APK ya koi bhi file select karein</Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.addMenuItem}
              activeOpacity={0.85}
              onPress={() => {
                setAddMenuOpen(false);
                onPickGallery();
              }}
            >
              <View style={styles.addMenuIcon}>
                <Ionicons name="images-outline" size={20} color="#38BDF8" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.addMenuTitle}>Pick Photos / Videos</Text>
                <Text style={styles.addMenuDesc}>Phone gallery se specific photos ya videos select karein</Text>
              </View>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.bgDark },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 8 },
  centerTitle: { color: '#E2E8F0', fontSize: 15, fontWeight: '800' },
  centerText: { color: '#94A3B8', fontSize: 12.5, textAlign: 'center', lineHeight: 18 },
  permissionBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginHorizontal: 14,
    marginTop: 10,
    padding: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(14, 165, 233, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.3)',
  },
  backupBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 14,
    marginTop: 10,
    padding: 11,
    borderRadius: 14,
    backgroundColor: 'rgba(99, 102, 241, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(129, 140, 248, 0.3)',
  },
  backupBarOnline: {
    backgroundColor: 'rgba(16, 185, 129, 0.1)',
    borderColor: 'rgba(52, 211, 153, 0.35)',
  },
  backupBarOffline: {
    backgroundColor: 'rgba(239, 68, 68, 0.08)',
    borderColor: 'rgba(248, 113, 113, 0.25)',
  },
  backupBarIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
  },
  backupBarIconOnline: { backgroundColor: 'rgba(52, 211, 153, 0.14)' },
  backupBarText: { flex: 1 },
  statusLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#7DD3FC' },
  statusDotOnline: { backgroundColor: '#34D399' },
  statusDotOffline: { backgroundColor: '#F87171' },
  backupBarTitle: { color: '#E2E8F0', fontSize: 13, fontWeight: '800', flexShrink: 1 },
  backupBarHint: { color: '#94A3B8', fontSize: 11, marginTop: 2 },
  backupBarBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#38BDF8',
  },
  backupBarBtnText: { color: '#0B1220', fontSize: 12, fontWeight: '900' },
  modeSwitch: {
    flexDirection: 'row',
    gap: 8,
    marginHorizontal: 14,
    marginTop: 10,
    padding: 4,
    borderRadius: 12,
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
  },
  modeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 9,
  },
  modeBtnActive: { backgroundColor: '#38BDF8' },
  modeText: { color: '#94A3B8', fontSize: 12, fontWeight: '800' },
  modeTextActive: { color: '#0B1220' },
  driveSearchRow: {
    flexDirection: 'row',
    gap: 8,
    marginHorizontal: 14,
    marginTop: 10,
  },
  driveSearchInput: {
    flex: 1,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.25)',
    color: '#E2E8F0',
    fontSize: 12.5,
  },
  driveSearchBtn: {
    width: 40,
    borderRadius: 11,
    backgroundColor: '#38BDF8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  driveMetaText: { color: '#94A3B8', fontSize: 11, marginHorizontal: 14, marginTop: 8 },
  permissionBody: { flex: 1, gap: 4 },
  permissionTitle: { color: '#E2E8F0', fontSize: 13, fontWeight: '800' },
  permissionText: { color: '#94A3B8', fontSize: 11.5, lineHeight: 16 },
  permissionActions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4, flexWrap: 'wrap' },
  grantBtn: { backgroundColor: '#38BDF8', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 },
  grantBtnText: { color: '#0B1220', fontSize: 12, fontWeight: '900' },
  ghostBtn: {
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.35)',
  },
  ghostBtnText: { color: '#7DD3FC', fontSize: 12, fontWeight: '800' },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 14,
    marginTop: 10,
    padding: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.3)',
  },
  errorText: { flex: 1, color: '#FCA5A5', fontSize: 11.5, lineHeight: 16 },
  foldersBox: { marginTop: 12, paddingHorizontal: 14, gap: 8 },
  foldersHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { color: '#E2E8F0', fontSize: 13, fontWeight: '800', letterSpacing: 0.2 },
  addFolderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.35)',
    backgroundColor: 'rgba(14, 165, 233, 0.1)',
  },
  addFolderText: { color: '#7DD3FC', fontSize: 11.5, fontWeight: '800' },
  chipScroll: { flexGrow: 0, flexShrink: 0 },
  folderChips: { gap: 8, alignItems: 'center' },
  folderChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
    maxWidth: 220,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: 'rgba(30, 41, 59, 0.7)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.22)',
  },
  folderChipText: { color: '#CBD5E1', fontSize: 11.5, fontWeight: '700', flexShrink: 1 },
  folderChipCount: { color: '#64748B', fontSize: 10.5, fontWeight: '700' },
  folderChipActive: { backgroundColor: '#38BDF8', borderColor: '#38BDF8' },
  folderChipTextActive: { color: '#0B1220' },
  folderChipCountActive: { color: '#0B1220' },
  folderHint: { color: '#64748B', fontSize: 11.5, lineHeight: 16 },
  staleText: { color: '#FCD34D', fontSize: 10.5 },
  restoreRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  restoreText: { color: '#7DD3FC', fontSize: 10.5, fontWeight: '700' },
  catRow: { gap: 8, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 4, alignItems: 'center' },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: 'rgba(30, 41, 59, 0.65)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.22)',
  },
  catChipActive: { backgroundColor: '#38BDF8', borderColor: '#38BDF8' },
  catChipText: { color: '#CBD5E1', fontSize: 12, fontWeight: '700' },
  catChipTextActive: { color: '#0B1220', fontWeight: '900' },
  catChipCount: { color: '#64748B', fontSize: 11, fontWeight: '700' },
  catChipCountActive: { color: '#0B1220' },
  grid: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 40 },
  gridRow: { gap: 8, marginBottom: 8 },
  tile: { borderRadius: 12, overflow: 'hidden', backgroundColor: 'rgba(30, 41, 59, 0.75)' },
  tileImage: { width: '100%', height: '100%' },
  tileIconWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 6, gap: 4 },
  tileName: { color: '#94A3B8', fontSize: 8.5, textAlign: 'center' },
  videoBadge: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: 'rgba(2, 6, 23, 0.75)',
  },
  videoBadgeText: { color: '#E2E8F0', fontSize: 8.5, fontWeight: '700' },
  syncedBadge: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 19,
    height: 19,
    borderRadius: 10,
    backgroundColor: '#34D399',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#020617',
  },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(2, 6, 23, 0.92)', justifyContent: 'center', padding: 14 },
  modalCard: { backgroundColor: '#0F172A', borderRadius: 18, padding: 14, borderWidth: 1, borderColor: 'rgba(56, 189, 248, 0.25)' },
  modalCardFull: { flex: 1, maxHeight: '100%' },
  previewPdfBox: { flex: 1, width: '100%', minHeight: 360, borderRadius: 12, backgroundColor: '#020617', overflow: 'hidden' },
  pdfCenter: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20 },
  pdfWebView: { flex: 1, backgroundColor: '#020617' },
  modalHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 10 },
  modalTitle: { flex: 1, color: '#E2E8F0', fontSize: 13, fontWeight: '800' },
  previewImage: { width: '100%', height: 360, borderRadius: 12, backgroundColor: '#020617' },
  previewFileBox: { alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 30 },
  previewFileName: { color: '#CBD5E1', fontSize: 12, textAlign: 'center' },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 10 },
  metaText: { color: '#94A3B8', fontSize: 11 },
  modalActions: { flexDirection: 'row', gap: 8, marginTop: 14 },
  shareBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: '#38BDF8',
  },
  shareBtnText: { color: '#0B1220', fontSize: 12.5, fontWeight: '900' },
  removeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.45)',
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
  },
  removeBtnText: { color: '#FCA5A5', fontSize: 12.5, fontWeight: '900' },
  openBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: '#34D399',
  },
  openBtnText: { color: '#0B1220', fontSize: 12.5, fontWeight: '900' },
  previewTextBox: { width: '100%', height: 360, borderRadius: 12, backgroundColor: '#020617', padding: 12 },
  previewTextScroll: { flex: 1 },
  previewText: { color: '#CBD5E1', fontSize: 12, lineHeight: 18 },
  addMenuCard: {
    backgroundColor: '#0F172A',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.3)',
    gap: 10,
  },
  addMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 13,
    backgroundColor: 'rgba(2, 6, 23, 0.55)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.16)',
  },
  addMenuIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addMenuTitle: { color: '#E2E8F0', fontSize: 13, fontWeight: '800' },
  addMenuDesc: { color: '#94A3B8', fontSize: 11, marginTop: 2 },
});
