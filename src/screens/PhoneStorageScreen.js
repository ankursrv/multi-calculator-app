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
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as FileSystem from 'expo-file-system/legacy';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { WebView } from 'react-native-webview';
import ScreenHeader from '../components/ScreenHeader';
import PcBackupModal from '../components/PcBackupModal';
import { Colors } from '../theme/colors';
import { HIT_SLOP } from '../theme/touch';
import { connectDesktop, loadConnection, saveConnection } from '../lib/pcBackup';
import {
  FILE_CATEGORIES,
  supported,
  getPermissionInfo,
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

// "PC Claude Storage" - phone ki saari files ek jagah, category ke hisab se.
// Photos / videos / audio media library se aate hain. Documents / PDF / text
// user ke chune hue folders se aate hain (Android SAF), kyunki OS kisi app ko
// poora phone khud scan karne nahi deta.

const NUM_COLUMNS = 3;

// PDF pages are drawn with PDF.js inside a WebView. The file data is passed as
// base64 so it works for both cache files and Android SAF files.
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
    msg.textContent = 'PDF viewer could not load. Check the internet connection.';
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

function Tile({ item, size, onPress, onLongPress }) {
  const visual = isVisual(item);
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
      {visual && item.uri ? (
        <Image source={{ uri: item.uri }} style={styles.tileImage} resizeMode="cover" />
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
    </TouchableOpacity>
  );
}

export default function PhoneStorageScreen({ onBack }) {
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
  const [pcStatus, setPcStatus] = useState({ state: 'checking', hostName: '', url: '' });
  const [gridWidth, setGridWidth] = useState(0);
  const [backupOpen, setBackupOpen] = useState(false);
  const mountedRef = useRef(true);
  const previewTokenRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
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
      } else if (mediaRes.reason === 'expoGo') {
        // The info card already explains this; no red error needed.
      } else {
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
      if (mountedRef.current) setPcStatus({ state: 'none', hostName: '', url: '' });
      return;
    }
    if (mountedRef.current) {
      setPcStatus((prev) =>
        prev.state === 'online' && prev.url === saved.url
          ? prev
          : { state: 'checking', hostName: saved.hostName || 'PC', url: saved.url }
      );
    }
    try {
      const live = await connectDesktop(saved.url, saved.pairCode, { timeoutMs: 3500 });
      await saveConnection(live);
      if (mountedRef.current) {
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

  useEffect(() => {
    if (!supported()) return undefined;
    // Timer keeps the first scan off the effect body (avoids a cascading
    // render right after mount).
    const timer = setTimeout(() => {
      scan();
    }, 0);
    return () => clearTimeout(timer);
  }, [scan]);

  // Coming back from phone settings must refresh the permission state, else the
  // screen keeps showing the old "access off" card.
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
      }
    });
    return () => {
      clearTimeout(pcTimer);
      sub.remove();
    };
  }, [scan, checkPc]);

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
          const readable = await getReadableUri(item);
          tempUri = readable.temp ? readable.uri : '';
          const base64 = await FileSystem.readAsStringAsync(readable.uri, {
            encoding: FileSystem.EncodingType.Base64,
          });
          if (!base64) throw new Error('empty');
          if (mountedRef.current && previewTokenRef.current === token) setPreviewPdfBase64(base64);
        } catch {
          if (mountedRef.current && previewTokenRef.current === token) {
            setPreviewPdfError('This PDF could not be read from the phone.');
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
      FileSystem.readAsStringAsync(item.uri, { encoding: FileSystem.EncodingType.UTF8 })
        .then((content) => setPreviewText(content))
        .catch(() => setPreviewTextError('File content could not be read.'))
        .finally(() => setPreviewTextLoading(false));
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

  const onOpenSettings = () => {
    Linking.openSettings().catch(() => setError('Settings did not open. Open phone settings and allow Photos access.'));
  };

  const onSelectMore = async () => {
    setBusy(true);
    const res = await selectMorePhotos();
    setBusy(false);
    if (res.ok) {
      setLoading(true);
      await scan();
    } else {
      // Old phones (Android 13 and below) have no such sheet: use the picker.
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
    setBusy(true);
    await scan();
    setBusy(false);
  };

  const removeItem = useCallback(async (item) => {
    if (!item) return;
    if (item.source === 'picked') {
      setPicked((prev) => prev.filter((i) => i.key !== item.key));
    } else {
      setHidden((prev) => (prev.includes(item.key) ? prev : [item.key, ...prev]));
      await hideItem(item.key);
    }
    closePreview();
  }, [closePreview]);

  const askRemoveItem = (item) => {
    Alert.alert('Remove file?', `${item.name}\nThe file stays on your phone. It only leaves this list.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => removeItem(item) },
    ]);
  };

  const onRestore = async () => {
    const next = await clearHidden();
    if (mountedRef.current) setHidden(next);
  };

  const onItemPress = (item) => {
    // All files open in the preview popup.
    openPreviewModal(item);
  };

  const allItems = useMemo(() => {
    const hideSet = new Set(hidden);
    return [...picked, ...items].filter((item) => !hideSet.has(item.key));
  }, [picked, items, hidden]);

  const counts = useMemo(() => countByCategory(allItems), [allItems]);
  const visible = useMemo(() => {
    let list = filterByCategory(allItems, category);
    if (folderFilter) list = list.filter((item) => item.folderUri === folderFilter);
    return list;
  }, [allItems, category, folderFilter]);
  const folderCounts = useMemo(() => {
    const map = {};
    allItems.forEach((item) => {
      if (item.folderUri) map[item.folderUri] = (map[item.folderUri] || 0) + 1;
    });
    return map;
  }, [allItems]);

  const tileSize = gridWidth > 0 ? (gridWidth - 8 * 2 - 8 * (NUM_COLUMNS - 1)) / NUM_COLUMNS : 0;
  const limited = !!(permission && permission.granted && permission.limited);
  const expoGo = !!(permission && permission.status === 'expo-go');

  if (!supported()) {
    return (
      <View style={styles.container}>
        <ScreenHeader title="PC Claude Storage" subtitle="Phone ki files" icon="folder-multiple" theme="blue" onBack={onBack} />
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
        title="PC Claude Storage"
        subtitle="Photos · Videos · Docs · PDF · Text"
        icon="folder-multiple"
        theme="blue"
        onBack={onBack}
        onReset={onRefresh}
      />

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
              ? `Ready to save files · ${pcStatus.url}`
              : pcStatus.state === 'offline'
                ? 'Open PC Claude Backup on your PC.'
                : pcStatus.state === 'checking'
                  ? 'Looking for your saved PC...'
                  : 'Save phone files to your PC over Wi-Fi.'}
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

      {permission && (limited || expoGo) ? (
        <View style={styles.permissionBox}>
          <MaterialCommunityIcons name="information-outline" size={24} color="#7DD3FC" />
          <View style={styles.permissionBody}>
            <Text style={styles.permissionTitle}>{limited ? 'Limited access' : 'Add your files'}</Text>
            <Text style={styles.permissionText}>
              {limited
                ? 'Only selected photos are visible. Select more photos, or add a folder.'
                : 'Expo Go cannot list the full gallery. Pick photos, or add a folder.'}
            </Text>
            <View style={styles.permissionActions}>
              <TouchableOpacity
                style={styles.grantBtn}
                onPress={limited ? onSelectMore : onPickGallery}
                activeOpacity={0.85}
                disabled={busy}
              >
                <Text style={styles.grantBtnText}>{limited ? 'Select photos' : 'Pick photos'}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.ghostBtn} onPress={onAddFolder} activeOpacity={0.85} disabled={busy}>
                <Text style={styles.ghostBtnText}>Add folder</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      ) : permission && !permission.granted ? (
        <View style={styles.permissionBox}>
          <MaterialCommunityIcons name="shield-key-outline" size={24} color="#7DD3FC" />
          <View style={styles.permissionBody}>
            <Text style={styles.permissionTitle}>Photo access is off</Text>
            <Text style={styles.permissionText}>
              Allow Photos access to see screenshots, WhatsApp and Instagram files.
            </Text>
            <View style={styles.permissionActions}>
              <TouchableOpacity style={styles.ghostBtn} onPress={onOpenSettings} activeOpacity={0.85} disabled={busy}>
                <Text style={styles.ghostBtnText}>Open settings</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.ghostBtn} onPress={onPickDocuments} activeOpacity={0.85} disabled={busy}>
                <Text style={styles.ghostBtnText}>Pick files</Text>
              </TouchableOpacity>
            </View>
          </View>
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

      {/* Folders row (documents / pdf / text) */}
      <View style={styles.foldersBox}>
        <View style={styles.foldersHead}>
          <Text style={styles.sectionTitle}>Folders</Text>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <TouchableOpacity
              onPress={onAddFolder}
              style={styles.addFolderBtn}
              activeOpacity={0.8}
              hitSlop={HIT_SLOP}
              disabled={busy}
            >
              <Ionicons name="add" size={15} color="#7DD3FC" />
              <Text style={styles.addFolderText}>Add folder</Text>
            </TouchableOpacity>
          </View>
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
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${f.name}`}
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
            <Text style={styles.restoreText}>
              {hidden.length} removed · Restore
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Category chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipScroll}
        contentContainerStyle={styles.catRow}
      >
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
          ListEmptyComponent={
            <View style={styles.centerBox}>
              <MaterialCommunityIcons name="folder-open-outline" size={40} color="#475569" />
              <Text style={styles.centerTitle}>No files here</Text>
              <Text style={styles.centerText}>
                {permission && (limited || expoGo)
                  ? 'Pick photos or add a folder to see files.'
                  : permission && !permission.granted
                    ? 'Open settings, then the files will show here.'
                    : 'Add a folder to see files from your phone.'}
              </Text>
            </View>
          }
          renderItem={({ item }) =>
            tileSize > 0 ? (
              <Tile
                item={item}
                size={tileSize}
                onPress={() => onItemPress(item)}
                onLongPress={() => askRemoveItem(item)}
              />
            ) : null
          }
        />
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
            ) : preview && isVisual(preview) && preview.uri ? (
              <Image source={{ uri: preview.uri }} style={styles.previewImage} resizeMode="contain" />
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
                style={styles.removeBtn}
                onPress={() => askRemoveItem(preview)}
                activeOpacity={0.85}
              >
                <Ionicons name="trash-outline" size={16} color="#FCA5A5" />
                <Text style={styles.removeBtnText}>Remove</Text>
              </TouchableOpacity>
            </View>
          </SafeAreaView>
        </View>
      </Modal>

      <PcBackupModal
        visible={backupOpen}
        items={allItems}
        onClose={() => {
          setBackupOpen(false);
          checkPc();
        }}
      />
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
    marginTop: 12,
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
    marginTop: 12,
    padding: 12,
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
  backupBarHint: { color: '#94A3B8', fontSize: 11, marginTop: 3 },
  backupBarBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#38BDF8',
  },
  backupBarBtnText: { color: '#0B1220', fontSize: 12, fontWeight: '900' },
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
  foldersBox: { marginTop: 14, paddingHorizontal: 14, gap: 8 },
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
  catRow: { gap: 8, paddingHorizontal: 14, paddingTop: 14, paddingBottom: 4, alignItems: 'center' },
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
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(2, 6, 23, 0.92)', justifyContent: 'center', padding: 14 },
  modalCard: { backgroundColor: '#0F172A', borderRadius: 18, padding: 14, borderWidth: 1, borderColor: 'rgba(56, 189, 248, 0.25)' },
  modalCardFull: { flex: 1, maxHeight: '100%' },
  previewPdfBox: { flex: 1, width: '100%', minHeight: 360, borderRadius: 12, backgroundColor: '#020617', overflow: 'hidden' },
  pdfCenter: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 20 },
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
    gap: 6,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: '#38BDF8',
  },
  shareBtnText: { color: '#0B1220', fontSize: 13, fontWeight: '900' },
  removeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.45)',
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
  },
  removeBtnText: { color: '#FCA5A5', fontSize: 13, fontWeight: '900' },
  openBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: '#38BDF8',
  },
  openBtnText: { color: '#0B1220', fontSize: 13, fontWeight: '900' },
  previewTextBox: { width: '100%', height: 360, borderRadius: 12, backgroundColor: '#020617', padding: 12 },
  previewTextScroll: { flex: 1 },
  previewText: { color: '#CBD5E1', fontSize: 12, lineHeight: 18 },
});
