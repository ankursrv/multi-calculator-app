import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  Animated,
  Easing,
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
  PanResponder,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BlurView, BlurTargetView } from 'expo-blur';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { WebView } from 'react-native-webview';
import { Asset } from 'expo-asset';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useVideoPlayer, VideoView } from 'expo-video';
import { ClayCyanSurface, ClayInset, ClaySurface } from '../components/ClayBox';
import { LinearGradient } from 'expo-linear-gradient';
import PcBackupModal from '../components/PcBackupModal';
import PcSyncPill, { PcDeviceIcon, PhoneDeviceIcon } from '../components/PcSyncPill';
import { HIT_SLOP } from '../theme/touch';
import {
  authHeaders,
  connectDesktop,
  deletePcFile,
  downloadPcFileToCache,
  fetchPcFiles,
  isItemBackedUp,
  loadConnection,
  loadDeviceName,
  loadDoneMap,
  markItemBackedUp,
  pcDownloadUrl,
  saveConnection,
  saveDoneMap,
  subscribeBackupActivity,
  uploadItem,
} from '../lib/pcBackup';
import {
  FILE_CATEGORIES,
  supported,
  getPermissionInfo,
  askPermission,
  loadPhoneSyncEnabled,
  savePhoneSyncEnabled,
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
  dedupePhoneItems,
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

let offlinePdfAssetsPromise = null;

async function loadOfflinePdfAssets() {
  if (!offlinePdfAssetsPromise) {
    offlinePdfAssetsPromise = (async () => {
      const [libAsset, workerAsset] = await Promise.all([
        Asset.fromModule(require('../../assets/pdf/pdf.min.pdfjs')).downloadAsync(),
        Asset.fromModule(require('../../assets/pdf/pdf.worker.min.pdfjs')).downloadAsync(),
      ]);
      const [libSource, workerSource] = await Promise.all([
        FileSystem.readAsStringAsync(libAsset.localUri || libAsset.uri, {
          encoding: FileSystem.EncodingType.UTF8,
        }),
        FileSystem.readAsStringAsync(workerAsset.localUri || workerAsset.uri, {
          encoding: FileSystem.EncodingType.UTF8,
        }),
      ]);
      if (!libSource || !workerSource) throw new Error('Offline PDF assets missing');
      return { libSource, workerSource };
    })().catch((err) => {
      offlinePdfAssetsPromise = null;
      throw err;
    });
  }
  return offlinePdfAssetsPromise;
}

function buildPdfHtml(base64, libSource, workerSource) {
  const safeBase64 = String(base64 || '').replace(/[^A-Za-z0-9+/=]/g, '');
  const safeLib = String(libSource || '').replace(/<\/script/gi, '<\\/script');
  const workerLiteral = JSON.stringify(String(workerSource || '')).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=5">
<style>
  html, body { margin: 0; padding: 0; background: #020617; }
  #pages { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 8px; }
  canvas { width: 100%; height: auto; background: #ffffff; border-radius: 4px; }
  #msg { color: #94A3B8; font-family: sans-serif; font-size: 14px; padding: 28px 16px; text-align: center; }
</style>
</head>
<body>
<div id="msg">Loading PDF...</div>
<div id="pages"></div>
<script>${safeLib}</script>
<script>
(function () {
  var msg = document.getElementById('msg');
  if (!window.pdfjsLib) {
    msg.textContent = 'Offline PDF preview unavailable. Use Open / Share below.';
    return;
  }
  try {
    var workerCode = ${workerLiteral};
    var workerBlob = new Blob([workerCode], { type: 'application/javascript' });
    pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(workerBlob);
  } catch (e) {}
  var raw = '${safeBase64}';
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

const VIDEO_EXTENSIONS = new Set(['mp4', 'mkv', 'avi', 'mov', '3gp', 'webm', 'm4v']);

function isVideoItem(item) {
  if (!item) return false;
  if (item.type === 'video' || item.category === 'video') return true;
  const ext = String(item.name || '').split('.').pop().toLowerCase();
  return VIDEO_EXTENSIONS.has(ext);
}

const AUDIO_EXTENSIONS = new Set(['mp3', 'm4a', 'wav', 'aac', 'ogg', 'opus', 'flac', 'amr', 'wma']);

function isAudioItem(item) {
  if (!item) return false;
  if (item.type === 'audio' || item.category === 'audio') return true;
  const ext = String(item.name || '').split('.').pop().toLowerCase();
  return AUDIO_EXTENSIONS.has(ext);
}

function PopupVideoPlayer({ source, videoKey }) {
  const [activeKey, setActiveKey] = useState(videoKey);
  const [firstFrameReady, setFirstFrameReady] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const prevKeyRef = useRef(null);
  const sourceReadyRef = useRef(true);
  const autoPlayedKeyRef = useRef('');

  if (activeKey !== videoKey) {
    setActiveKey(videoKey);
    setFirstFrameReady(false);
    setVideoError(false);
  }

  const player = useVideoPlayer(source, (p) => {
    p.loop = false;
    p.play();
  });

  useEffect(() => {
    let fallbackTimer = null;
    const isInitial = prevKeyRef.current === null;
    const isSwitch = !isInitial && prevKeyRef.current !== videoKey;
    prevKeyRef.current = videoKey;

    if (isInitial) {
      sourceReadyRef.current = true;
      autoPlayedKeyRef.current = videoKey;
    } else if (isSwitch) {
      sourceReadyRef.current = false;
      autoPlayedKeyRef.current = '';
    }

    const markSourceTransitioned = () => {
      sourceReadyRef.current = true;
    };

    const scheduleFallbackReveal = () => {
      if (fallbackTimer) clearTimeout(fallbackTimer);
      fallbackTimer = setTimeout(() => {
        if (sourceReadyRef.current) setFirstFrameReady(true);
      }, 600);
    };

    const subSource = player.addListener('sourceChange', markSourceTransitioned);
    const subLoad = player.addListener('sourceLoad', markSourceTransitioned);
    const subStatus = player.addListener('statusChange', ({ status }) => {
      if (status === 'loading') {
        markSourceTransitioned();
      } else if (status === 'error') {
        markSourceTransitioned();
        setVideoError(true);
        setFirstFrameReady(true);
      } else if (status === 'readyToPlay' && sourceReadyRef.current) {
        if (autoPlayedKeyRef.current !== videoKey) {
          autoPlayedKeyRef.current = videoKey;
          try {
            player.play();
          } catch {
            // ignore play error during rapid switch
          }
        }
        scheduleFallbackReveal();
      }
    });

    if (isInitial && player.status === 'readyToPlay') {
      scheduleFallbackReveal();
    } else if (isInitial && player.status === 'error') {
      setVideoError(true);
      setFirstFrameReady(true);
    }

    return () => {
      if (fallbackTimer) clearTimeout(fallbackTimer);
      subSource.remove();
      subLoad.remove();
      subStatus.remove();
    };
  }, [player, videoKey]);

  useEffect(() => {
    return () => {
      try {
        player.pause();
      } catch {
        // Player may already be released on unmount.
      }
    };
  }, [player]);

  return (
    <View style={styles.previewVideoWrap} collapsable={false}>
      <VideoView
        player={player}
        style={[styles.previewVideo, { opacity: firstFrameReady && !videoError ? 1 : 0 }]}
        contentFit="contain"
        nativeControls
        useExoShutter={false}
        fullscreenOptions={{ enable: true }}
        surfaceType={Platform.OS === 'android' ? 'textureView' : undefined}
        onFirstFrameRender={() => {
          if (sourceReadyRef.current) setFirstFrameReady(true);
        }}
      />
      {!firstFrameReady ? (
        <View style={styles.previewVideoCover} pointerEvents="none">
          <ActivityIndicator color="#38BDF8" />
        </View>
      ) : videoError ? (
        <View style={styles.previewVideoCover}>
          <MaterialCommunityIcons name="video-off-outline" size={40} color="#64748B" />
          <Text style={styles.previewFileName}>Video could not be played.</Text>
        </View>
      ) : null}
    </View>
  );
}

function createPreviewSwipeResponder(getNav, slideAnim, animatingRef) {
  return PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => {
      if (animatingRef.current || !getNav().active) return false;
      return (
        Math.abs(gesture.dx) > 14 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.35
      );
    },
    onPanResponderMove: (_, gesture) => {
      if (animatingRef.current) return;
      const nav = getNav();
      const blocked = (gesture.dx > 0 && !nav.hasPrev) || (gesture.dx < 0 && !nav.hasNext);
      slideAnim.setValue(blocked ? gesture.dx * 0.22 : gesture.dx * 0.9);
    },
    onPanResponderRelease: (_, gesture) => {
      const nav = getNav();
      if (animatingRef.current) return;
      const dx = gesture.dx;
      const isNext = dx < 0;
      const passed = Math.abs(dx) > 56 || (Math.abs(gesture.vx) > 0.45 && Math.abs(dx) > 20);
      const canNavigate = passed && (isNext ? nav.hasNext : nav.hasPrev);
      if (canNavigate && typeof nav.navigate === 'function') {
        nav.navigate(isNext ? 1 : -1, dx);
        return;
      }
      Animated.spring(slideAnim, {
        toValue: 0,
        useNativeDriver: true,
        friction: 8,
        tension: 80,
      }).start();
    },
    onPanResponderTerminate: () => {
      if (!animatingRef.current) {
        Animated.spring(slideAnim, {
          toValue: 0,
          useNativeDriver: true,
          friction: 8,
          tension: 80,
        }).start();
      }
    },
  });
}

function formatAudioTime(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

function PopupAudioPlayer({ source, name }) {
  const player = useAudioPlayer(source, { updateInterval: 200 });
  const status = useAudioPlayerStatus(player);
  const [trackWidth, setTrackWidth] = useState(0);
  const duration = Number(status?.duration) || 0;
  const currentTime = Number(status?.currentTime) || 0;
  const progress = duration > 0 ? Math.max(0, Math.min(1, currentTime / duration)) : 0;
  const playing = !!status?.playing;
  const hasError = !!status?.error;
  const loaded = !!status?.isLoaded;

  useEffect(() => {
    return () => {
      try {
        player.pause();
      } catch {
        // Player may already be released on unmount.
      }
    };
  }, [player]);

  const seekPlayer = (seconds) => {
    try {
      const res = player.seekTo(seconds);
      if (res && typeof res.catch === 'function') res.catch(() => {});
    } catch {
      // Ignore seek errors while loading.
    }
  };

  const togglePlay = () => {
    if (hasError) return;
    if (playing) {
      try {
        player.pause();
      } catch {
        // ignore
      }
      return;
    }
    if (duration > 0 && currentTime >= duration - 0.25) seekPlayer(0);
    try {
      player.play();
    } catch {
      // ignore
    }
  };

  const skipBy = (delta) => {
    if (hasError || !duration) return;
    const target = Math.max(0, Math.min(duration, currentTime + delta));
    seekPlayer(target);
  };

  const onSeekPress = (event) => {
    if (hasError || !duration || !trackWidth) return;
    const x = Number(event?.nativeEvent?.locationX) || 0;
    const ratio = Math.max(0, Math.min(1, x / trackWidth));
    seekPlayer(ratio * duration);
  };

  return (
    <View style={styles.previewAudioCard}>
      <View style={styles.previewAudioArt}>
        <MaterialCommunityIcons name="music-note" size={54} color="#38BDF8" />
      </View>
      <Text style={styles.previewAudioName} numberOfLines={2}>
        {name || 'Audio file'}
      </Text>

      {hasError ? (
        <Text style={styles.previewAudioError}>Audio could not be played.</Text>
      ) : (
        <>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={onSeekPress}
            onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
            disabled={!duration}
            style={styles.previewAudioTrackWrap}
          >
            <View style={styles.previewAudioTrack}>
              <View style={[styles.previewAudioFill, { width: `${progress * 100}%` }]} />
            </View>
          </TouchableOpacity>

          <View style={styles.previewAudioTimes}>
            <Text style={styles.previewAudioTime}>{formatAudioTime(currentTime)}</Text>
            <Text style={styles.previewAudioTime}>{duration > 0 ? formatAudioTime(duration) : '--:--'}</Text>
          </View>

          <View style={styles.previewAudioControls}>
            <TouchableOpacity
              onPress={() => skipBy(-10)}
              disabled={!duration}
              activeOpacity={0.8}
              style={[styles.previewAudioSkipBtn, !duration && styles.previewAudioBtnDisabled]}
            >
              <MaterialCommunityIcons name="rewind-10" size={26} color="#CBD5E1" />
            </TouchableOpacity>
            <TouchableOpacity onPress={togglePlay} activeOpacity={0.86} style={styles.previewAudioPlayBtn}>
              <Ionicons name={playing ? 'pause' : 'play'} size={30} color="#04101E" />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => skipBy(10)}
              disabled={!duration}
              activeOpacity={0.8}
              style={[styles.previewAudioSkipBtn, !duration && styles.previewAudioBtnDisabled]}
            >
              <MaterialCommunityIcons name="fast-forward-10" size={26} color="#CBD5E1" />
            </TouchableOpacity>
          </View>

          {!loaded ? (
            <View style={styles.previewAudioLoading}>
              <ActivityIndicator size="small" color="#38BDF8" />
              <Text style={styles.previewAudioHint}>Loading audio...</Text>
            </View>
          ) : !playing ? (
            <Text style={styles.previewAudioHint}>Tap play to listen</Text>
          ) : null}
        </>
      )}
    </View>
  );
}

const Tile = React.memo(function Tile({ item, size, backedUp, imageHeaders, onPress, onLongPress }) {
  const visual = isVisual(item);
  const canShowImg = visual && item.uri && (item.source !== 'pc' || isImageName(item.name));
  const source = canShowImg
    ? imageHeaders
      ? { uri: item.uri, headers: imageHeaders }
      : { uri: item.uri }
    : null;

  return (
    <TouchableOpacity
      style={{ width: size, height: size }}
      onPress={() => onPress?.(item)}
      onLongPress={() => onLongPress?.(item)}
      delayLongPress={350}
      activeOpacity={0.82}
      accessibilityRole="button"
      accessibilityLabel={item.name}
    >
      <ClaySurface
        small
        radius={22}
        wrapperStyle={{ width: size, height: size }}
        style={styles.tileInner}
      >
        {source ? (
          <Image source={source} style={styles.tileImage} resizeMode="cover" />
        ) : (
          <View style={styles.tileIconWrap}>
            <MaterialCommunityIcons
              name={iconForCategory(item.category)}
              size={30}
              color={colorForCategory(item.category)}
            />
            <Text style={styles.tileName} numberOfLines={1}>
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
            <Ionicons name="cloud" size={11} color="#FFFFFF" />
          </View>
        ) : null}
      </ClaySurface>
    </TouchableOpacity>
  );
});

export default function PhoneStorageScreen({ onBack }) {
  const [activeTab, setActiveTab] = useState('phone'); // 'phone' | 'drive'
  const [permission, setPermission] = useState(null);
  const [items, setItems] = useState([]);
  const [picked, setPicked] = useState([]);
  const [folders, setFolders] = useState([]);
  const [staleFolders, setStaleFolders] = useState([]);
  const [hidden, setHidden] = useState([]);
  const [category, setCategory] = useState('all');
  const [phoneCats, setPhoneCats] = useState([]);
  const [folderFilter, setFolderFilter] = useState(null);
  const [loading, setLoading] = useState(supported);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewText, setPreviewText] = useState('');
  const [previewTextLoading, setPreviewTextLoading] = useState(false);
  const [previewTextError, setPreviewTextError] = useState('');
  const [previewPdfHtml, setPreviewPdfHtml] = useState('');
  const [previewPdfLoading, setPreviewPdfLoading] = useState(false);
  const [previewPdfError, setPreviewPdfError] = useState('');
  const [previewBusyAction, setPreviewBusyAction] = useState(null);

  const [pcStatus, setPcStatus] = useState({ state: 'checking', hostName: '', url: '' });
  const [syncActivity, setSyncActivity] = useState({ active: false, fileName: '', current: 0, total: 0 });
  const [savedConn, setSavedConn] = useState(null);
  const [doneMap, setDoneMap] = useState({});
  const [gridWidth, setGridWidth] = useState(0);
  const [backupOpen, setBackupOpen] = useState(false);
  const [syncEnabled, setSyncEnabled] = useState(false);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [tabRowWidth, setTabRowWidth] = useState(0);
  const [tabSlide] = useState(() => new Animated.Value(0));
  const [syncToggleAnim] = useState(() => new Animated.Value(0));
  const [previewSlideAnim] = useState(() => new Animated.Value(0));
  const [previewFadeAnim] = useState(() => new Animated.Value(1));

  useEffect(() => {
    Animated.timing(syncToggleAnim, {
      toValue: syncEnabled ? 1 : 0,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [syncEnabled, syncToggleAnim]);

  useEffect(() => {
    Animated.timing(tabSlide, {
      toValue: activeTab === 'drive' ? 1 : 0,
      duration: 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [activeTab, tabSlide]);

  // PC Drive browser state
  const [driveFiles, setDriveFiles] = useState([]);
  const [driveDevices, setDriveDevices] = useState([]);
  const [driveSelectedDevices, setDriveSelectedDevices] = useState([]);
  const [driveTotal, setDriveTotal] = useState(0);
  const [driveBytes, setDriveBytes] = useState(0);
  const [driveQuery, setDriveQuery] = useState('');
  const [driveCats, setDriveCats] = useState([]);
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveError, setDriveError] = useState('');
  const [filterSheetMounted, setFilterSheetMounted] = useState(false);
  const [filterSheetTab, setFilterSheetTab] = useState('drive');
  const [draftDevices, setDraftDevices] = useState([]);
  const [draftCats, setDraftCats] = useState([]);
  const [filterSheetAnim] = useState(() => new Animated.Value(0));

  const mountedRef = useRef(true);
  const blurTargetRef = useRef(null);
  const lastDriveLoadRef = useRef('');
  const previewTokenRef = useRef(0);
  const previewAnimatingRef = useRef(false);
  const previewNavRef = useRef({ navigate: null, hasPrev: false, hasNext: false, active: false });

  useEffect(() => {
    mountedRef.current = true;
    const unsubActivity = subscribeBackupActivity((act) => {
      if (mountedRef.current) setSyncActivity(act);
    });
    return () => {
      mountedRef.current = false;
      unsubActivity();
    };
  }, []);

  const refreshSyncState = useCallback(async () => {
    const [conn, done] = await Promise.all([loadConnection(), loadDoneMap()]);
    if (!mountedRef.current) return;
    setSavedConn(conn);
    setDoneMap(done || {});
  }, []);

  const scan = useCallback(async (overrideEnabled) => {
    setError('');
    const [perm, savedSync, savedFolders] = await Promise.all([
      getPermissionInfo(),
      loadPhoneSyncEnabled(),
      loadFolders(),
    ]);
    if (mountedRef.current) {
      setPermission(perm);
      setFolders(savedFolders);
    }

    const isExpoGoMode = perm.status === 'expo-go';
    const effectiveEnabled =
      typeof overrideEnabled === 'boolean'
        ? overrideEnabled
        : savedSync !== null
          ? savedSync && (perm.granted || isExpoGoMode)
          : !!perm.granted;

    if (mountedRef.current) setSyncEnabled(effectiveEnabled);

    if (!effectiveEnabled) {
      if (!mountedRef.current) return;
      setStaleFolders([]);
      setItems([]);
      setLoading(false);
      return;
    }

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
    async (connOverride, qVal = driveQuery, catVal = driveCats, devVal = driveSelectedDevices) => {
      const devList = Array.isArray(devVal) ? devVal : devVal ? [devVal] : [];
      const catList = Array.isArray(catVal) ? catVal : catVal && catVal !== 'all' ? [catVal] : [];
      lastDriveLoadRef.current = `${savedConn?.url || ''}|${qVal}|${catList.join(',')}|${devList.join(',')}`;
      const conn = connOverride || savedConn || (await loadConnection());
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
        const res = await fetchPcFiles(conn, {
          q: qVal,
          category: catList.length ? catList : 'all',
          device: devList,
          limit: 240,
        });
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
    [savedConn, driveQuery, driveCats, driveSelectedDevices]
  );

  const driveFilterCount = driveSelectedDevices.length + driveCats.length;
  const phoneFilterCount = phoneCats.length;
  const activeFilterCount = activeTab === 'drive' ? driveFilterCount : phoneFilterCount;

  // Modal mount ke baad animation start karein, warna Android par pehla frame skip ho kar popup jhatke se khulta hai.
  useEffect(() => {
    if (!filterSheetMounted) return undefined;
    filterSheetAnim.setValue(0);
    const timer = setTimeout(() => {
      Animated.timing(filterSheetAnim, {
        toValue: 1,
        duration: 280,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }).start();
    }, 32);
    return () => {
      clearTimeout(timer);
      filterSheetAnim.stopAnimation();
    };
  }, [filterSheetMounted, filterSheetAnim]);

  const closeFilterSheet = useCallback(() => {
    Animated.timing(filterSheetAnim, {
      toValue: 0,
      duration: 220,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished && mountedRef.current) setFilterSheetMounted(false);
    });
  }, [filterSheetAnim]);

  const openFilterSheet = useCallback(
    (tab = activeTab) => {
      setFilterSheetTab(tab);
      if (tab === 'drive') {
        setDraftDevices(driveSelectedDevices);
        setDraftCats(driveCats);
      } else {
        setDraftDevices([]);
        setDraftCats(phoneCats);
      }
      setFilterSheetMounted(true);
    },
    [activeTab, driveSelectedDevices, driveCats, phoneCats]
  );

  const applyFilterSheet = useCallback(() => {
    if (filterSheetTab === 'drive') {
      setDriveSelectedDevices(draftDevices);
      setDriveCats(draftCats);
      lastDriveLoadRef.current = `${savedConn?.url || ''}|${driveQuery}|${draftCats.join(',')}|${draftDevices.join(',')}`;
      loadDriveFiles(savedConn, driveQuery, draftCats, draftDevices);
    } else {
      setPhoneCats(draftCats);
      setCategory('all');
    }
    closeFilterSheet();
  }, [filterSheetTab, draftDevices, draftCats, savedConn, driveQuery, loadDriveFiles, closeFilterSheet]);

  const toggleDraftDevice = useCallback((dev) => {
    setDraftDevices((prev) => (prev.includes(dev) ? prev.filter((d) => d !== dev) : [...prev, dev]));
  }, []);

  const toggleDraftCat = useCallback((id) => {
    if (id === 'all') {
      setDraftCats([]);
      return;
    }
    setDraftCats((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));
  }, []);

  // Live search: jaise-jaise text type hoga, thoda ruk kar results refresh honge.
  // Empty query par bhi debounce ke baad original list wapas aa jayegi.
  const driveSearchSeqRef = useRef(0);
  const driveSearchTimerRef = useRef(null);
  useEffect(() => {
    if (!supported() || activeTab !== 'drive') return undefined;
    driveSearchSeqRef.current += 1;
    const seq = driveSearchSeqRef.current;
    if (driveSearchTimerRef.current) clearTimeout(driveSearchTimerRef.current);
    driveSearchTimerRef.current = setTimeout(() => {
      if (!mountedRef.current || driveSearchSeqRef.current !== seq) return;
      const loadKey = `${savedConn?.url || ''}|${driveQuery}|${driveCats.join(',')}|${driveSelectedDevices.join(',')}`;
      if (loadKey === lastDriveLoadRef.current) return;
      lastDriveLoadRef.current = loadKey;
      loadDriveFiles(savedConn, driveQuery, driveCats, driveSelectedDevices);
    }, 450);
    return () => {
      if (driveSearchTimerRef.current) clearTimeout(driveSearchTimerRef.current);
    };
  }, [driveQuery, activeTab, savedConn, driveCats, driveSelectedDevices, loadDriveFiles]);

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

  const pdfPreviewOpen = !!(preview && isPdfFile(preview));

  const openPreviewModal = useCallback((item) => {
    const token = previewTokenRef.current + 1;
    previewTokenRef.current = token;
    setPreview(item);
    setPreviewPdfHtml('');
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
          const [base64, assets] = await Promise.all([
            FileSystem.readAsStringAsync(readUri, {
              encoding: FileSystem.EncodingType.Base64,
            }),
            loadOfflinePdfAssets(),
          ]);
          if (!base64) throw new Error('empty');
          if (mountedRef.current && previewTokenRef.current === token) {
            setPreviewPdfHtml(buildPdfHtml(base64, assets.libSource, assets.workerSource));
          }
        } catch {
          if (mountedRef.current && previewTokenRef.current === token) {
            setPreviewPdfError('This PDF could not be previewed.');
          }
        } finally {
          if (tempUri) FileSystem.deleteAsync(tempUri, { idempotent: true }).catch(() => { });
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
          if (tempUri) FileSystem.deleteAsync(tempUri, { idempotent: true }).catch(() => { });
          if (mountedRef.current && previewTokenRef.current === token) setPreviewTextLoading(false);
        }
      })();
    } else {
      setPreviewText('');
      setPreviewTextLoading(false);
      setPreviewTextError('');
    }
  }, [savedConn]);

  const closePreview = useCallback(() => {
    setPreview(null);
    setPreviewText('');
    setPreviewTextLoading(false);
    setPreviewTextError('');
    setPreviewPdfHtml('');
    setPreviewPdfLoading(false);
    setPreviewPdfError('');
    setPreviewBusyAction(null);
    previewAnimatingRef.current = false;
    previewSlideAnim.setValue(0);
    previewFadeAnim.setValue(1);
  }, [previewSlideAnim, previewFadeAnim]);

  const onSharePreview = async (item) => {
    if (!item || previewBusyAction) return;
    setPreviewBusyAction('share');
    let tempUri = '';
    let sharedOk = false;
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
      await Sharing.shareAsync(shareUri, {
        mimeType: isPdfFile(item) ? 'application/pdf' : undefined,
        dialogTitle: item.name || 'Open file',
      });
      sharedOk = true;
    } catch (err) {
      Alert.alert('Could not open file', err?.message || 'Try again.');
    } finally {
      if (tempUri) {
        if (sharedOk) {
          // Keep cached copy briefly so external PDF/viewer apps can finish reading it.
          setTimeout(() => {
            FileSystem.deleteAsync(tempUri, { idempotent: true }).catch(() => { });
          }, 60000);
        } else {
          FileSystem.deleteAsync(tempUri, { idempotent: true }).catch(() => { });
        }
      }
      if (mountedRef.current) setPreviewBusyAction(null);
    }
  };

  const onBackupSingle = async (item) => {
    if (!item || previewBusyAction) return;
    if (!savedConn || pcStatus.state !== 'online') {
      setBackupOpen(true);
      return;
    }
    setPreviewBusyAction('backup');
    try {
      const activeDevice = await loadDeviceName();
      const res = await uploadItem(savedConn, savedConn.pairCode, item, activeDevice);
      const nextDone = { ...doneMap };
      markItemBackedUp(nextDone, item, savedConn);
      await saveDoneMap(nextDone);
      if (mountedRef.current) setDoneMap(nextDone);
      Alert.alert('Backed up', res?.skipped ? 'Already saved on PC.' : 'Saved to your PC.');
    } catch (err) {
      Alert.alert('Backup failed', err?.message || 'Could not upload to PC.');
    } finally {
      if (mountedRef.current) setPreviewBusyAction(null);
    }
  };

  const onDeletePcPreview = useCallback((item) => {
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
  }, [savedConn, closePreview, loadDriveFiles]);

  const onOpenSettings = () => {
    Linking.openSettings().catch(() => setError('Settings did not open. Open phone settings and allow Photos access.'));
  };

  const onTogglePhoneSync = async () => {
    if (busy) return;
    if (syncEnabled) {
      await savePhoneSyncEnabled(false);
      if (mountedRef.current) setSyncEnabled(false);
      await scan(false);
      return;
    }

    if (expoGo) {
      await savePhoneSyncEnabled(true);
      if (mountedRef.current) setSyncEnabled(true);
      await scan(true);
      if (picked.length === 0) onPickGallery();
      return;
    }

    if (permission?.granted) {
      await savePhoneSyncEnabled(true);
      if (mountedRef.current) {
        setSyncEnabled(true);
        setLoading(true);
      }
      await scan(true);
      return;
    }

    if (permission?.canAskAgain !== false) {
      setBusy(true);
      const res = await askPermission();
      setBusy(false);
      if (mountedRef.current) setPermission(res);
      if (res.granted) {
        await savePhoneSyncEnabled(true);
        if (mountedRef.current) {
          setSyncEnabled(true);
          setLoading(true);
        }
        await scan(true);
      } else if (res.canAskAgain === false && res.status !== 'expo-go') {
        onOpenSettings();
      }
      return;
    }

    onOpenSettings();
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
      setCategory((prev) => (prev === 'pending' ? 'pending' : 'all'));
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
      setCategory((prev) => (prev === 'pending' ? 'pending' : 'all'));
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

  const askRemoveItem = useCallback((item) => {
    if (item?.source === 'pc') {
      onDeletePcPreview(item);
      return;
    }
    Alert.alert('Remove file?', `${item.name}\nThe file stays on your phone. It only leaves this list.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => removeItem(item) },
    ]);
  }, [onDeletePcPreview, removeItem]);

  const onRestore = async () => {
    const next = await clearHidden();
    if (mountedRef.current) setHidden(next);
  };

  const allItems = useMemo(() => {
    const hideSet = new Set(hidden);
    return dedupePhoneItems([...picked, ...items]).filter((item) => !hideSet.has(item.key));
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
        : phoneCats.length > 0
          ? allItems.filter((item) => phoneCats.includes(item.category))
          : filterByCategory(allItems, 'all');
    if (folderFilter) list = list.filter((item) => item.folderUri === folderFilter);
    return list;
  }, [allItems, category, phoneCats, folderFilter, savedConn, doneMap]);

  const folderCounts = useMemo(() => {
    const map = {};
    allItems.forEach((item) => {
      if (item.folderUri) map[item.folderUri] = (map[item.folderUri] || 0) + 1;
    });
    return map;
  }, [allItems]);

  const driveHeaders = useMemo(() => (savedConn ? authHeaders(savedConn) : null), [savedConn]);
  const previewList = activeTab === 'drive' ? driveFiles : visible;
  const previewIndex = preview ? previewList.findIndex((i) => i.key === preview.key) : -1;
  const hasPrevPreview = previewIndex > 0;
  const hasNextPreview = previewIndex >= 0 && previewIndex < previewList.length - 1;

  const navigatePreview = useCallback(
    (direction, dragDx = null) => {
      if (previewAnimatingRef.current) return;
      const nextIdx = previewIndex + direction;
      if (nextIdx < 0 || nextIdx >= previewList.length) return;
      const target = previewList[nextIdx];
      const involveVideo = isVideoItem(preview) || isVideoItem(target);
      const exitX =
        direction > 0 ? Math.min(-32, (dragDx ?? 0) - 24) : Math.max(32, (dragDx ?? 0) + 24);
      const enterX = direction > 0 ? 36 : -36;

      previewAnimatingRef.current = true;
      previewSlideAnim.stopAnimation();
      previewFadeAnim.stopAnimation();

      if (involveVideo) {
        // Single-stage slide-in at full opacity avoids any exit->enter teleport blink on TextureView.
        previewFadeAnim.setValue(1);
        openPreviewModal(target);
        previewSlideAnim.setValue(enterX);
        Animated.timing(previewSlideAnim, {
          toValue: 0,
          duration: 210,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start(() => {
          previewAnimatingRef.current = false;
        });
        return;
      }

      Animated.parallel([
        Animated.timing(previewSlideAnim, {
          toValue: exitX,
          duration: 90,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(previewFadeAnim, {
          toValue: 0,
          duration: 90,
          useNativeDriver: true,
        }),
      ]).start(() => {
        if (!mountedRef.current) {
          previewAnimatingRef.current = false;
          return;
        }
        openPreviewModal(target);
        previewSlideAnim.setValue(enterX);
        requestAnimationFrame(() => {
          if (!mountedRef.current) {
            previewAnimatingRef.current = false;
            return;
          }
          Animated.parallel([
            Animated.timing(previewSlideAnim, {
              toValue: 0,
              duration: 190,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
            Animated.timing(previewFadeAnim, {
              toValue: 1,
              duration: 190,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
          ]).start(() => {
            previewAnimatingRef.current = false;
          });
        });
      });
    },
    [
      previewIndex,
      previewList,
      preview,
      previewSlideAnim,
      previewFadeAnim,
      openPreviewModal,
    ]
  );

  // Ref is only read by the memoized responder below; keep it in sync so
  // gesture handlers always see the latest preview/navigation state.
  useEffect(() => {
    previewNavRef.current = {
      navigate: navigatePreview,
      hasPrev: hasPrevPreview,
      hasNext: hasNextPreview,
      active: !!preview,
    };
  }, [navigatePreview, hasPrevPreview, hasNextPreview, preview]);

  // eslint-disable-next-line react-hooks/refs -- refs are only read inside gesture handlers, not during render
  const [previewSwipeResponder] = useState(() =>
    createPreviewSwipeResponder(() => previewNavRef.current, previewSlideAnim, previewAnimatingRef)
  );

  const syncTrackBg = syncToggleAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['#1E293B', '#0EA5E9'],
  });
  const syncThumbX = syncToggleAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [3, 27],
  });

  const tileSize = gridWidth > 0 ? (gridWidth - 16 * 2 - 12 * (NUM_COLUMNS - 1)) / NUM_COLUMNS : 0;
  const expoGo = !!(permission && permission.status === 'expo-go');
  const pillState = syncActivity.active
    ? 'syncing'
    : pcStatus.state === 'online'
      ? 'live'
      : 'offline';

  const renderPhoneItem = useCallback(
    ({ item }) =>
      tileSize > 0 ? (
        <Tile
          item={item}
          size={tileSize}
          backedUp={savedConn ? isItemBackedUp(item, savedConn, doneMap) : false}
          onPress={openPreviewModal}
          onLongPress={askRemoveItem}
        />
      ) : null,
    [tileSize, savedConn, doneMap, openPreviewModal, askRemoveItem]
  );

  const renderDriveItem = useCallback(
    ({ item }) =>
      tileSize > 0 ? (
        <Tile
          item={item}
          size={tileSize}
          backedUp
          imageHeaders={driveHeaders}
          onPress={openPreviewModal}
          onLongPress={onDeletePcPreview}
        />
      ) : null,
    [tileSize, driveHeaders, openPreviewModal, onDeletePcPreview]
  );

  const renderHeader = (statusLabel, dotColor) => (
    <View style={styles.clayHeader}>
      {onBack ? (
        <TouchableOpacity
          onPress={onBack}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ClaySurface small radius={16} style={styles.headerBackBtn}>
            <Ionicons name="chevron-back" size={20} color="#CBD5E1" />
          </ClaySurface>
        </TouchableOpacity>
      ) : null}

      <ClayCyanSurface radius={18} style={styles.headerAppIcon}>
        <Ionicons name="folder" size={22} color="#FFFFFF" />
      </ClayCyanSurface>

      <View style={styles.headerTitleCol}>
        <Text style={styles.headerTitle} numberOfLines={1}>PC Cloud Storage</Text>
        <ClayInset radius={999} style={styles.headerSyncBadge}>
          <View style={[styles.headerSyncDot, { backgroundColor: dotColor }]} />
          <Text style={styles.headerSyncText} numberOfLines={1}>{statusLabel}</Text>
        </ClayInset>
      </View>
    </View>
  );

  if (!supported()) {
    return (
      <View style={styles.container}>
        {renderHeader('Sirf phone par', '#38BDF8')}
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
    <BlurTargetView ref={blurTargetRef} style={styles.container}>
      <LinearGradient
        colors={['rgba(56, 189, 248, 0.09)', 'rgba(99, 102, 241, 0.03)', 'rgba(14, 19, 35, 0)']}
        locations={[0, 0.45, 1]}
        style={styles.ambientGlow}
        pointerEvents="none"
      />
      {renderHeader(
        savedConn ? `${syncedCount}/${allItems.length} synced to PC` : 'Photos · Videos · Docs · PDF',
        pillState === 'offline' ? '#FBBF24' : '#34D399'
      )}

      {/* 1. Connection Status Card (Claymorphism) */}
      <View style={styles.cardMargin}>
        <ClaySurface radius={26} style={styles.backupBar}>
          <View style={styles.backupBarTop}>
            <PcSyncPill state={pillState} fullWidth />
            <TouchableOpacity onPress={() => setBackupOpen(true)} activeOpacity={0.85}>
              <ClayCyanSurface radius={16} style={styles.backupBarBtn}>
                <Ionicons name="cloud-upload-outline" size={16} color="#04101E" />
                <Text style={styles.backupBarBtnText}>
                  {pillState === 'syncing' ? 'Syncing' : pcStatus.state === 'online' ? 'Backup' : 'Connect'}
                </Text>
              </ClayCyanSurface>
            </TouchableOpacity>
          </View>

          <View style={styles.backupBarMeta}>
            <View style={styles.backupBarTitleRow}>
              <Text style={styles.backupBarTitle} numberOfLines={1}>
                {pillState === 'syncing'
                  ? `Syncing${syncActivity.total > 0 ? ` (${syncActivity.current}/${syncActivity.total})` : ''} · ${syncActivity.fileName || 'Uploading...'}`
                  : pcStatus.state === 'online'
                    ? `Connected to PC`
                    : pcStatus.state === 'offline'
                      ? `PC is offline`
                      : pcStatus.state === 'checking'
                        ? 'Checking PC connection...'
                        : 'Backup to PC'}
              </Text>
              <View
                style={[
                  styles.statusDot,
                  (pillState === 'live' || pillState === 'syncing') && styles.statusDotOnline,
                  pillState === 'offline' && styles.statusDotOffline,
                ]}
              />
            </View>
            <Text style={styles.backupBarHint} numberOfLines={1}>
              {pillState === 'syncing'
                ? 'Keeping Phone & PC in sync · No duplicate copies'
                : pcStatus.state === 'online'
                  ? pendingCount === 0
                    ? 'All files backed up · Tap Backup to manage'
                    : `${pendingCount} files waiting · ${pcStatus.url}`
                  : pcStatus.state === 'offline'
                    ? 'Open CloudVault PC on your PC (same Wi-Fi).'
                    : pcStatus.state === 'checking'
                      ? 'Looking for your saved PC...'
                      : 'Scan QR or enter PC address to start.'}
            </Text>
          </View>
        </ClaySurface>
      </View>

      {/* 2. Segmented Switch: Smooth Sliding Pill (Phone Files vs PC Drive) */}
      <View style={styles.cardMargin}>
        <ClayInset radius={999} style={styles.modeSwitch}>
          <View
            style={styles.modeSwitchRow}
            accessibilityRole="tablist"
            onLayout={(e) => {
              const w = e.nativeEvent.layout.width;
              if (w > 0 && Math.abs(w - tabRowWidth) > 1) setTabRowWidth(w);
            }}
          >
            {tabRowWidth > 0 ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.modeSliderWrap,
                  {
                    width: (tabRowWidth - 6) / 2,
                    transform: [
                      {
                        translateX: tabSlide.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0, (tabRowWidth - 6) / 2 + 6],
                        }),
                      },
                    ],
                  },
                ]}
              >
                <ClayCyanSurface radius={999} wrapperStyle={styles.modeSliderFill} style={styles.modeSliderFill} />
              </Animated.View>
            ) : null}

            <TouchableOpacity
              style={styles.modeBtnWrap}
              onPress={() => setActiveTab('phone')}
              activeOpacity={0.85}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'phone' }}
            >
              <View style={styles.modeBtn}>
                <PhoneDeviceIcon size={17} tone={activeTab === 'phone' ? 'onCyan' : 'dark'} />
                <Text style={activeTab === 'phone' ? styles.modeTextActive : styles.modeText}>
                  Phone Files ({allItems.length})
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.modeBtnWrap}
              onPress={() => {
                setActiveTab('drive');
                loadDriveFiles();
              }}
              activeOpacity={0.85}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'drive' }}
            >
              <View style={styles.modeBtn}>
                <PcDeviceIcon size={17} tone={activeTab === 'drive' ? 'onCyan' : 'dark'} />
                <Text style={activeTab === 'drive' ? styles.modeTextActive : styles.modeText}>
                  PC Drive{driveTotal > 0 ? ` (${driveTotal})` : ''}
                </Text>
              </View>
            </TouchableOpacity>
          </View>
        </ClayInset>
      </View>

      {activeTab === 'phone' ? (
        <>
          {/* 3. Phone Data Sync Toggle Card */}
          {permission ? (
            <View style={[styles.cardMargin, styles.permissionBox]}>
              <Text style={styles.permissionTitle} numberOfLines={1}>
                Sync Phone Data
              </Text>
              <TouchableOpacity
                onPress={onTogglePhoneSync}
                activeOpacity={0.85}
                disabled={busy}
                accessibilityRole="switch"
                accessibilityLabel="Sync Phone Data"
                accessibilityState={{ checked: syncEnabled }}
              >
                <Animated.View style={[styles.syncToggleTrack, { backgroundColor: syncTrackBg }]}>
                  <Animated.View
                    style={[
                      styles.syncToggleThumb,
                      { transform: [{ translateX: syncThumbX }] },
                    ]}
                  />
                </Animated.View>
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
              <View style={styles.foldersActions}>
                <TouchableOpacity
                  onPress={() => setAddMenuOpen(true)}
                  activeOpacity={0.85}
                  hitSlop={HIT_SLOP}
                  disabled={busy}
                >
                  <ClaySurface small radius={999} style={styles.addFolderBtn}>
                    <Ionicons name="add" size={15} color="#67E8F9" />
                    <Text style={styles.addFolderText}>Add Folder / Files</Text>
                  </ClaySurface>
                </TouchableOpacity>
                <View style={styles.phoneFilterWrap}>
                  <TouchableOpacity
                    style={[styles.phoneFilterBtn, phoneFilterCount > 0 && styles.driveFilterBtnActive]}
                    onPress={() => openFilterSheet('phone')}
                    hitSlop={HIT_SLOP}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel="Filter files"
                  >
                    <MaterialCommunityIcons
                      name="tune"
                      size={18}
                      color={phoneFilterCount > 0 ? '#38BDF8' : '#67E8F9'}
                    />
                  </TouchableOpacity>
                  {phoneFilterCount > 0 ? (
                    <View pointerEvents="none" style={styles.phoneFilterBadge}>
                      <Text style={styles.driveFilterBadgeText}>{phoneFilterCount}</Text>
                    </View>
                  ) : null}
                </View>
              </View>
            </View>

            {folders.length === 0 ? null : (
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
                onPress={() => {
                  setCategory(category === 'pending' ? 'all' : 'pending');
                  setPhoneCats([]);
                }}
                activeOpacity={0.85}
              >
                {category === 'pending' ? (
                  <ClayCyanSurface radius={999} style={styles.catChipBtn}>
                    <Text style={styles.catChipTextActive}>Not Backed Up</Text>
                    <Text style={styles.catChipCountActive}>{pendingCount}</Text>
                  </ClayCyanSurface>
                ) : (
                  <ClayInset radius={999} style={styles.catChipBtn}>
                    <Text style={styles.catChipText}>Not Backed Up</Text>
                    <Text style={styles.catChipCount}>{pendingCount}</Text>
                  </ClayInset>
                )}
              </TouchableOpacity>
            ) : null}
            {FILE_CATEGORIES.map((cat) => {
              const active =
                category !== 'pending' &&
                (cat.id === 'all' ? phoneCats.length === 0 : phoneCats.includes(cat.id));
              const n = counts[cat.id] || 0;
              if (cat.id !== 'all' && n === 0) return null;
              return (
                <TouchableOpacity
                  key={cat.id}
                  onPress={() => {
                    setCategory('all');
                    setPhoneCats(cat.id === 'all' ? [] : [cat.id]);
                  }}
                  activeOpacity={0.85}
                >
                  {active ? (
                    <ClayCyanSurface radius={999} style={styles.catChipBtn}>
                      <Text style={styles.catChipTextActive}>{cat.label}</Text>
                      <Text style={styles.catChipCountActive}>{n}</Text>
                    </ClayCyanSurface>
                  ) : (
                    <ClayInset radius={999} style={styles.catChipBtn}>
                      <Text style={styles.catChipText}>{cat.label}</Text>
                      <Text style={styles.catChipCount}>{n}</Text>
                    </ClayInset>
                  )}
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
              style={styles.gridFlex}
              data={visible}
              keyExtractor={(item) => item.key}
              numColumns={NUM_COLUMNS}
              contentContainerStyle={styles.grid}
              columnWrapperStyle={styles.gridRow}
              onLayout={(e) => setGridWidth(e.nativeEvent.layout.width)}
              initialNumToRender={18}
              maxToRenderPerBatch={18}
              updateCellsBatchingPeriod={50}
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
              renderItem={renderPhoneItem}
            />
          )}
        </>
      ) : (
        /* PC DRIVE TWO-WAY BROWSER */
        <View style={{ flex: 1 }}>
          <View style={styles.driveSearchBar}>
            <View style={[styles.driveSearchRow, activeFilterCount > 0 && styles.driveSearchRowActive]}>
              <TextInput
                style={styles.driveSearchInput}
                value={driveQuery}
                onChangeText={setDriveQuery}
                onSubmitEditing={() => loadDriveFiles(savedConn, driveQuery, driveCats, driveSelectedDevices)}
                placeholder="Search files stored on PC..."
                placeholderTextColor="#64748B"
                returnKeyType="search"
              />
              {driveQuery ? (
                <TouchableOpacity
                  style={styles.driveSearchClearBtn}
                  onPress={() => {
                    setDriveQuery('');
                    loadDriveFiles(savedConn, '', driveCats, driveSelectedDevices);
                  }}
                  hitSlop={HIT_SLOP}
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                >
                  <Ionicons name="close" size={18} color="#94A3B8" />
                </TouchableOpacity>
              ) : (
                <Ionicons name="search-outline" size={18} color="#64748B" style={styles.driveSearchIcon} />
              )}
            </View>

            <View style={styles.driveFilterWrap}>
              <TouchableOpacity
                style={[styles.driveFilterBtn, activeFilterCount > 0 && styles.driveFilterBtnActive]}
                onPress={openFilterSheet}
                hitSlop={HIT_SLOP}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="Filter files"
              >
                <MaterialCommunityIcons
                  name="tune"
                  size={20}
                  color={activeFilterCount > 0 ? '#38BDF8' : '#67E8F9'}
                />
              </TouchableOpacity>
              {activeFilterCount > 0 ? (
                <View pointerEvents="none" style={styles.driveFilterBadge}>
                  <Text style={styles.driveFilterBadgeText}>{activeFilterCount}</Text>
                </View>
              ) : null}
            </View>
          </View>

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
              <TouchableOpacity onPress={() => setBackupOpen(true)} activeOpacity={0.85}>
                <ClayCyanSurface
                  radius={16}
                  wrapperStyle={styles.connectDriveWrap}
                  style={styles.connectDriveBtn}
                >
                  <Ionicons name="cloud-outline" size={16} color="#04101E" />
                  <Text style={styles.grantBtnText}>Connect PC</Text>
                </ClayCyanSurface>
              </TouchableOpacity>
            </View>
          ) : (
            <FlatList
              style={styles.gridFlex}
              data={driveFiles}
              keyExtractor={(item) => item.key}
              numColumns={NUM_COLUMNS}
              contentContainerStyle={styles.grid}
              columnWrapperStyle={styles.gridRow}
              onLayout={(e) => setGridWidth(e.nativeEvent.layout.width)}
              initialNumToRender={18}
              maxToRenderPerBatch={18}
              updateCellsBatchingPeriod={50}
              windowSize={7}
              removeClippedSubviews={Platform.OS === 'android'}
              refreshing={refreshing}
              onRefresh={onRefresh}
              ListEmptyComponent={
                <View style={styles.centerBox}>
                  <MaterialCommunityIcons name="cloud-outline" size={40} color="#475569" />
                  <Text style={styles.centerTitle}>No files on PC Drive</Text>
                  <Text style={styles.centerText}>Back up files from Phone Files tab to browse them here.</Text>
                </View>
              }
              renderItem={renderDriveItem}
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

            <View
              style={[styles.previewSlideClip, pdfPreviewOpen && styles.previewSlideClipFull]}
              {...previewSwipeResponder.panHandlers}
            >
              <Animated.View
                style={[
                  pdfPreviewOpen && styles.previewSlideClipFull,
                  {
                    transform: [{ translateX: previewSlideAnim }],
                    opacity: previewFadeAnim,
                  },
                ]}
              >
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
                      disabled={!!previewBusyAction}
                    >
                      <Ionicons name="open-outline" size={16} color="#0B1220" />
                      <Text style={styles.openBtnText}>Open in PDF App</Text>
                    </TouchableOpacity>
                  </View>
                ) : previewPdfHtml ? (
                  <WebView
                    originWhitelist={['*']}
                    source={{ html: previewPdfHtml, baseUrl: 'https://localhost' }}
                    style={styles.pdfWebView}
                    javaScriptEnabled
                    domStorageEnabled
                    bounces={false}
                    showsVerticalScrollIndicator
                  />
                ) : null}
              </View>
            ) : preview && isVideoItem(preview) && preview.uri ? (
              <PopupVideoPlayer
                videoKey={preview.key}
                source={
                  preview.source === 'pc' && driveHeaders
                    ? { uri: preview.uri, headers: driveHeaders }
                    : { uri: preview.uri }
                }
              />
            ) : preview && isAudioItem(preview) && preview.uri ? (
              <PopupAudioPlayer
                key={preview.key}
                name={preview.name}
                source={
                  preview.source === 'pc' && driveHeaders
                    ? { uri: preview.uri, headers: driveHeaders }
                    : { uri: preview.uri }
                }
              />
            ) : preview && isVisual(preview) && preview.uri && (preview.source !== 'pc' || isImageName(preview.name)) ? (
              <Image
                key={preview.key}
                source={
                  preview.source === 'pc' && driveHeaders
                    ? { uri: preview.uri, headers: driveHeaders }
                    : { uri: preview.uri }
                }
                style={styles.previewImage}
                resizeMode="contain"
                fadeDuration={0}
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
              </Animated.View>
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.shareBtn}
                onPress={() => onSharePreview(preview)}
                activeOpacity={0.85}
                disabled={!!previewBusyAction}
              >
                {previewBusyAction === 'share' ? (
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
                  disabled={!!previewBusyAction}
                >
                  {previewBusyAction === 'backup' ? (
                    <ActivityIndicator size="small" color="#0B1220" />
                  ) : (
                    <>
                      <Ionicons name="cloud-upload-outline" size={16} color="#0B1220" />
                      <Text style={styles.openBtnText}>
                        {savedConn && isItemBackedUp(preview, savedConn, doneMap) ? 'Synced' : 'Backup'}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity
                style={styles.removeBtn}
                onPress={() => askRemoveItem(preview)}
                activeOpacity={0.85}
                disabled={!!previewBusyAction}
              >
                <Ionicons name="trash-outline" size={16} color="#FCA5A5" />
                <Text style={styles.removeBtnText}>{preview?.source === 'pc' ? 'Delete' : 'Remove'}</Text>
              </TouchableOpacity>
            </View>
          </SafeAreaView>

          <View style={styles.previewNavRow}>
            <TouchableOpacity
              onPress={() => navigatePreview(-1)}
              disabled={!hasPrevPreview}
              activeOpacity={0.8}
              style={[styles.previewNavBtn, !hasPrevPreview && styles.previewNavBtnDisabled]}
            >
              <Ionicons name="chevron-back" size={18} color={hasPrevPreview ? '#E2E8F0' : '#475569'} />
              <Text style={[styles.previewNavText, !hasPrevPreview && styles.previewNavTextDisabled]}>
                Prev
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => navigatePreview(1)}
              disabled={!hasNextPreview}
              activeOpacity={0.8}
              style={[styles.previewNavBtn, !hasNextPreview && styles.previewNavBtnDisabled]}
            >
              <Text style={[styles.previewNavText, !hasNextPreview && styles.previewNavTextDisabled]}>
                Next
              </Text>
              <Ionicons name="chevron-forward" size={18} color={hasNextPreview ? '#E2E8F0' : '#475569'} />
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <PcBackupModal
        visible={backupOpen}
        items={allItems}
        onBackupDone={() => {
          refreshSyncState();
          if (activeTab === 'drive') loadDriveFiles();
        }}
        onClose={() => {
          setBackupOpen(false);
          checkPc();
          refreshSyncState();
        }}
      />

      {/* PC Drive Filter bottom sheet (smooth animated open/close) */}
      <Modal
        visible={filterSheetMounted}
        transparent
        animationType="none"
        onRequestClose={closeFilterSheet}
      >
        <View style={styles.filterSheetBackdropContainer}>
          <Animated.View
            style={[
              styles.filterSheetBackdrop,
              {
                opacity: filterSheetAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, 1],
                }),
              },
            ]}
          >
            <BlurView
              pointerEvents="none"
              blurTarget={Platform.OS === 'android' ? blurTargetRef : undefined}
              intensity={85}
              tint="dark"
              blurMethod="dimezisBlurViewSdk31Plus"
              style={StyleSheet.absoluteFillObject}
            />
            <TouchableOpacity
              style={{ flex: 1 }}
              activeOpacity={1}
              onPress={closeFilterSheet}
              accessibilityLabel="Close filters"
            />
          </Animated.View>
          <Animated.View
            style={[
              styles.filterSheet,
              {
                transform: [
                  {
                    translateY: filterSheetAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: ['100%', '0%'],
                    }),
                  },
                ],
              },
            ]}
          >
            <View style={styles.filterSheetHandle} />
            <View style={styles.filterSheetHead}>
              <Text style={styles.filterSheetTitle}>Filter Files</Text>
              <TouchableOpacity
                onPress={closeFilterSheet}
                hitSlop={HIT_SLOP}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Close filters"
              >
                <Ionicons name="close" size={22} color="#E2E8F0" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.filterSheetBody} showsVerticalScrollIndicator={false}>
              {filterSheetTab === 'drive' ? (
                <>
                  <Text style={styles.filterLabel}>Device</Text>
                  <View style={styles.filterChipWrap}>
                    {driveDevices.map((dev) => {
                      const active = draftDevices.includes(dev);
                      return (
                        <TouchableOpacity
                          key={dev}
                          onPress={active ? undefined : () => toggleDraftDevice(dev)}
                          activeOpacity={0.85}
                        >
                          <LinearGradient
                            colors={
                              active
                                ? ['#7AD7FF', '#38BDF8', '#0EA5E9']
                                : ['#050814', '#080D1D', '#0E1428']
                            }
                            locations={active ? [0, 0.5, 1] : [0, 0.45, 1]}
                            start={{ x: 0.08, y: 0 }}
                            end={{ x: 0.92, y: 1 }}
                            style={[styles.catChipBase, active ? styles.catChipActive : styles.catChipInactive]}
                          >
                            <PhoneDeviceIcon size={14} tone={active ? 'onCyan' : 'dark'} />
                            <Text style={active ? styles.catChipTextActive : styles.catChipText}>{dev}</Text>
                            {active ? (
                              <TouchableOpacity
                                onPress={() => toggleDraftDevice(dev)}
                                hitSlop={HIT_SLOP}
                                activeOpacity={0.8}
                                accessibilityRole="button"
                                accessibilityLabel={`Remove ${dev}`}
                              >
                                <Ionicons name="close" size={13} color="#04101E" />
                              </TouchableOpacity>
                            ) : null}
                          </LinearGradient>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </>
              ) : null}

              <Text style={styles.filterLabel}>File Type</Text>
              <View style={styles.filterChipWrap}>
                {FILE_CATEGORIES.map((cat) => {
                  const active = cat.id === 'all' ? draftCats.length === 0 : draftCats.includes(cat.id);
                  return (
                    <TouchableOpacity
                      key={cat.id}
                      onPress={
                        cat.id === 'all'
                          ? () => toggleDraftCat('all')
                          : active
                            ? undefined
                            : () => toggleDraftCat(cat.id)
                      }
                      activeOpacity={0.85}
                    >
                      <LinearGradient
                        colors={
                          active
                            ? ['#7AD7FF', '#38BDF8', '#0EA5E9']
                            : ['#050814', '#080D1D', '#0E1428']
                        }
                        locations={active ? [0, 0.5, 1] : [0, 0.45, 1]}
                        start={{ x: 0.08, y: 0 }}
                        end={{ x: 0.92, y: 1 }}
                        style={[styles.catChipBase, active ? styles.catChipActive : styles.catChipInactive]}
                      >
                        <Text style={active ? styles.catChipTextActive : styles.catChipText}>
                          {cat.label}
                        </Text>
                        {active && cat.id !== 'all' ? (
                          <TouchableOpacity
                            onPress={() => toggleDraftCat(cat.id)}
                            hitSlop={HIT_SLOP}
                            activeOpacity={0.8}
                            accessibilityRole="button"
                            accessibilityLabel={`Remove ${cat.label}`}
                          >
                            <Ionicons name="close" size={13} color="#04101E" />
                          </TouchableOpacity>
                        ) : null}
                      </LinearGradient>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>

            <TouchableOpacity
              onPress={applyFilterSheet}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Apply Filters"
            >
              <ClayCyanSurface
                radius={999}
                wrapperStyle={styles.applyFiltersWrap}
                style={styles.applyFiltersBtn}
              >
                <Text style={styles.applyFiltersText}>Apply Filters</Text>
              </ClayCyanSurface>
            </TouchableOpacity>
          </Animated.View>
        </View>
      </Modal>

      {/* Add Folder / Files picker modal */}
      <Modal visible={addMenuOpen} transparent animationType="fade" onRequestClose={() => setAddMenuOpen(false)}>
        <View style={styles.modalBackdrop}>
          <ClaySurface radius={28} style={styles.addMenuCard}>
            <View style={styles.modalHead}>
              <Text style={styles.modalTitle}>Add Folder / Files</Text>
              <TouchableOpacity onPress={() => setAddMenuOpen(false)} hitSlop={HIT_SLOP} activeOpacity={0.8}>
                <ClaySurface small radius={14} style={styles.closeBtnCircle}>
                  <Ionicons name="close" size={16} color="#CBD5E1" />
                </ClaySurface>
              </TouchableOpacity>
            </View>

            {Platform.OS === 'android' ? (
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => {
                  setAddMenuOpen(false);
                  onAddFolder();
                }}
              >
                <ClayInset radius={18} style={styles.addMenuItem}>
                  <ClaySurface small radius={14} style={styles.addMenuIcon}>
                    <MaterialCommunityIcons name="folder-plus-outline" size={20} color="#67E8F9" />
                  </ClaySurface>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.addMenuTitle}>Add Folder (Auto-Sync)</Text>
                    <Text style={styles.addMenuDesc}>Download, Documents, WhatsApp ya DCIM folder add karein</Text>
                  </View>
                </ClayInset>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => {
                setAddMenuOpen(false);
                onPickDocuments();
              }}
            >
              <ClayInset radius={18} style={styles.addMenuItem}>
                <ClaySurface small radius={14} style={styles.addMenuIcon}>
                  <MaterialCommunityIcons name="file-plus-outline" size={20} color="#67E8F9" />
                </ClaySurface>
                <View style={{ flex: 1 }}>
                  <Text style={styles.addMenuTitle}>Pick Files</Text>
                  <Text style={styles.addMenuDesc}>PDF, Word, Excel, ZIP, APK ya koi bhi file select karein</Text>
                </View>
              </ClayInset>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => {
                setAddMenuOpen(false);
                onPickGallery();
              }}
            >
              <ClayInset radius={18} style={styles.addMenuItem}>
                <ClaySurface small radius={14} style={styles.addMenuIcon}>
                  <Ionicons name="images-outline" size={20} color="#67E8F9" />
                </ClaySurface>
                <View style={{ flex: 1 }}>
                  <Text style={styles.addMenuTitle}>Pick Photos / Videos</Text>
                  <Text style={styles.addMenuDesc}>Phone gallery se specific photos ya videos select karein</Text>
                </View>
              </ClayInset>
            </TouchableOpacity>
          </ClaySurface>
        </View>
      </Modal>
    </BlurTargetView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0E1323' },
  ambientGlow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 240,
  },
  cardMargin: { marginHorizontal: 16, marginTop: 12 },
  clayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: 'rgba(14, 19, 35, 0.88)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  headerBackBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerAppIcon: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleCol: { flex: 1, alignItems: 'flex-start' },
  headerTitle: { color: '#DEE1F9', fontSize: 17, fontWeight: '800', letterSpacing: -0.2 },
  headerSyncBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 3,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  headerSyncDot: { width: 6, height: 6, borderRadius: 3 },
  headerSyncText: { color: '#7BD0FF', fontSize: 11, fontWeight: '600' },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 8 },
  centerTitle: { color: '#DEE1F9', fontSize: 15, fontWeight: '800' },
  centerText: { color: '#BDC8D1', fontSize: 12.5, textAlign: 'center', lineHeight: 18 },
  permissionBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 0,
    paddingVertical: 6,
  },
  permissionTitle: { color: '#DEE1F9', fontSize: 14, fontWeight: '700', flex: 1 },
  syncToggleTrack: {
    width: 52,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  syncToggleThumb: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    elevation: 3,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 3,
  },
  grantBtn: {
    paddingHorizontal: 15,
    paddingVertical: 9,
  },
  backupBar: {
    flexDirection: 'column',
    padding: 15,
  },
  backupBarTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  backupBarMeta: { marginTop: 11, paddingLeft: 2, gap: 2 },
  backupBarTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  statusDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#38BDF8' },
  statusDotOnline: { backgroundColor: '#34D399' },
  statusDotOffline: { backgroundColor: '#FFC176' },
  backupBarTitle: { color: '#DEE1F9', fontSize: 14, fontWeight: '600', flexShrink: 1 },
  backupBarHint: { color: '#BDC8D1', fontSize: 12 },
  backupBarBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 15,
    paddingVertical: 10,
  },
  backupBarBtnText: { color: '#001E2C', fontSize: 12.5, fontWeight: '700' },
  modeSwitch: { padding: 5 },
  modeSwitchRow: {
    flexDirection: 'row',
    gap: 6,
    position: 'relative',
  },
  modeSliderWrap: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    zIndex: 1,
  },
  modeSliderFill: {
    flex: 1,
    height: '100%',
  },
  modeBtnWrap: { flex: 1, zIndex: 2 },
  modeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 999,
  },
  modeText: { color: '#94A3B8', fontSize: 13, fontWeight: '600' },
  modeTextActive: { color: '#04101E', fontSize: 13, fontWeight: '700' },
  driveSearchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginTop: 12,
  },
  driveSearchRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 46,
    borderRadius: 14,
    backgroundColor: '#080D1D',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    borderTopColor: 'rgba(2, 4, 12, 0.85)',
    paddingLeft: 16,
    paddingRight: 14,
  },
  driveSearchRowActive: {
    borderColor: '#38BDF8',
    borderTopColor: '#38BDF8',
    shadowColor: '#38BDF8',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 2,
  },
  driveSearchIcon: { marginRight: 2 },
  driveSearchInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 0,
    color: '#DEE1F9',
    fontSize: 12.5,
  },
  driveSearchClearBtn: { padding: 4 },
  driveFilterWrap: { width: 46, height: 46, overflow: 'visible' },
  driveFilterBtn: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: '#0B1426',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    borderTopColor: 'rgba(2, 4, 12, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  driveFilterBtnActive: {
    borderColor: '#38BDF8',
    borderTopColor: '#38BDF8',
    shadowColor: '#38BDF8',
    shadowOpacity: 0.25,
    shadowRadius: 8,
  },
  driveFilterBadge: {
    position: 'absolute',
    top: -6,
    right: -6,
    zIndex: 10,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 4,
    backgroundColor: '#F97316',
    borderWidth: 1.5,
    borderColor: '#0E1323',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  driveFilterBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  filterSheetBackdropContainer: { flex: 1, justifyContent: 'flex-end' },
  filterSheetBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(4, 7, 16, 0.35)',
  },
  catChipBase: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  catChipActive: { borderColor: 'rgba(255, 255, 255, 0.28)' },
  catChipInactive: {
    borderColor: 'rgba(255, 255, 255, 0.045)',
    borderTopColor: 'rgba(2, 4, 12, 0.85)',
  },
  filterSheet: {
    backgroundColor: '#0B1426',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: 'rgba(56, 189, 248, 0.14)',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 24,
    maxHeight: '82%',
  },
  filterSheetHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#475569',
    marginBottom: 16,
  },
  filterSheetHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  filterSheetTitle: { color: '#FFFFFF', fontSize: 20, fontWeight: '800' },
  filterSheetBody: { flexGrow: 0, maxHeight: 420 },
  filterLabel: { color: '#94A3B8', fontSize: 13, fontWeight: '600', marginBottom: 10, marginTop: 4 },
  filterChipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
    marginBottom: 18,
  },
  applyFiltersWrap: { width: '100%', marginTop: 4 },
  applyFiltersBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
  },
  applyFiltersText: { color: '#04101E', fontSize: 15, fontWeight: '800' },
  driveMetaText: { color: '#BDC8D1', fontSize: 11, marginHorizontal: 16, marginTop: 8 },
  connectDriveWrap: {
    marginTop: 10,
  },
  connectDriveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 22,
    paddingVertical: 11,
  },
  grantBtnText: { color: '#001E2C', fontSize: 12.5, fontWeight: '700' },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 12,
    borderRadius: 16,
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.3)',
  },
  errorText: { flex: 1, color: '#FCA5A5', fontSize: 11.5, lineHeight: 16 },
  foldersBox: { marginTop: 14, paddingHorizontal: 16, gap: 10 },
  foldersHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { color: '#DEE1F9', fontSize: 16, fontWeight: '700', letterSpacing: -0.2 },
  addFolderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  addFolderText: { color: '#7BD0FF', fontSize: 12, fontWeight: '600' },
  foldersActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  phoneFilterWrap: { width: 34, height: 32, overflow: 'visible' },
  phoneFilterBtn: {
    width: 34,
    height: 32,
    borderRadius: 14,
    backgroundColor: '#0B1426',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    borderTopColor: 'rgba(2, 4, 12, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  phoneFilterBadge: {
    position: 'absolute',
    top: -5,
    right: -5,
    zIndex: 10,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 3,
    backgroundColor: '#F97316',
    borderWidth: 1.5,
    borderColor: '#0E1323',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  chipScroll: { flexGrow: 0, flexShrink: 0 },
  folderChips: { gap: 8, alignItems: 'center' },
  folderChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
    maxWidth: 220,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#080D1D',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.045)',
    borderTopColor: 'rgba(2, 4, 12, 0.85)',
  },
  folderChipText: { color: '#E2E8F0', fontSize: 12, fontWeight: '600', flexShrink: 1 },
  folderChipCount: { color: '#94A3B8', fontSize: 11.5, fontWeight: '600' },
  folderChipActive: {
    backgroundColor: '#38BDF8',
    borderTopColor: 'rgba(255, 255, 255, 0.55)',
    borderBottomColor: '#0369A1',
  },
  folderChipTextActive: { color: '#04101E' },
  folderChipCountActive: { color: '#04101E' },
  folderHint: { color: '#64748B', fontSize: 11.5, lineHeight: 16 },
  staleText: { color: '#FCD34D', fontSize: 10.5 },
  restoreRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  restoreText: { color: '#67E8F9', fontSize: 11, fontWeight: '600' },
  catRow: { gap: 10, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4, alignItems: 'center' },
  catChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  catChipText: { color: '#CBD5E1', fontSize: 12, fontWeight: '600' },
  catChipTextActive: { color: '#04101E', fontSize: 12, fontWeight: '700' },
  catChipCount: { color: '#94A3B8', fontSize: 11.5, fontWeight: '600' },
  catChipCountActive: { color: 'rgba(4, 16, 30, 0.8)', fontSize: 11.5, fontWeight: '700' },
  gridFlex: { flex: 1 },
  grid: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 40 },
  gridRow: { gap: 12, marginBottom: 12 },
  tileInner: { flex: 1, width: '100%', height: '100%' },
  tileImage: { width: '100%', height: '100%' },
  tileIconWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 10, gap: 6 },
  tileName: { color: '#CBD5E1', fontSize: 11, fontWeight: '600', textAlign: 'center' },
  videoBadge: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: 'rgba(2, 6, 23, 0.78)',
  },
  videoBadgeText: { color: '#E2E8F0', fontSize: 8.5, fontWeight: '700' },
  syncedBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#10B981',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.55,
    shadowRadius: 5,
  },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(4, 7, 16, 0.86)', justifyContent: 'center', padding: 16 },
  modalCard: {
    backgroundColor: '#182038',
    maxHeight: '100%',
    borderRadius: 26,
    padding: 16,
    borderTopWidth: 1.5,
    borderLeftWidth: 1.2,
    borderRightWidth: 1.5,
    borderBottomWidth: 2.5,
    borderTopColor: 'rgba(255, 255, 255, 0.16)',
    borderLeftColor: 'rgba(255, 255, 255, 0.11)',
    borderRightColor: 'rgba(3, 6, 15, 0.7)',
    borderBottomColor: 'rgba(2, 4, 12, 0.9)',
  },
  modalCardFull: { flex: 1, maxHeight: '100%' },
  previewSlideClip: { overflow: 'hidden', flexShrink: 1, minHeight: 0 },
  previewSlideClipFull: { flex: 1 },
  previewPdfBox: { flex: 1, width: '100%', minHeight: 360, borderRadius: 16, backgroundColor: '#020617', overflow: 'hidden' },
  pdfCenter: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20 },
  pdfWebView: { flex: 1, backgroundColor: '#020617' },
  modalHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 },
  modalTitle: { flex: 1, color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  closeBtnCircle: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewImage: { width: '100%', height: 360, maxHeight: '100%', borderRadius: 16, backgroundColor: '#020617' },
  previewVideoWrap: {
    width: '100%',
    height: 360,
    maxHeight: '100%',
    borderRadius: 16,
    backgroundColor: '#020617',
    overflow: 'hidden',
  },
  previewVideo: {
    width: '100%',
    height: '100%',
    backgroundColor: '#020617',
  },
  previewVideoCover: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#020617',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    zIndex: 10,
    elevation: 10,
  },
  previewAudioCard: {
    width: '100%',
    borderRadius: 16,
    backgroundColor: '#020617',
    paddingHorizontal: 18,
    paddingVertical: 24,
    alignItems: 'center',
    gap: 10,
  },
  previewAudioArt: {
    width: 92,
    height: 92,
    borderRadius: 46,
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  previewAudioName: { color: '#DEE1F9', fontSize: 14, fontWeight: '700', textAlign: 'center' },
  previewAudioError: { color: '#FCA5A5', fontSize: 12, textAlign: 'center', paddingVertical: 8 },
  previewAudioTrackWrap: { width: '100%', paddingVertical: 10 },
  previewAudioTrack: {
    width: '100%',
    height: 6,
    borderRadius: 3,
    backgroundColor: '#1E293B',
    overflow: 'hidden',
  },
  previewAudioFill: { height: '100%', borderRadius: 3, backgroundColor: '#38BDF8' },
  previewAudioTimes: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: -4,
  },
  previewAudioTime: { color: '#94A3B8', fontSize: 11, fontWeight: '600' },
  previewAudioControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 30,
    marginTop: 4,
  },
  previewAudioSkipBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#182038',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewAudioBtnDisabled: { opacity: 0.45 },
  previewAudioPlayBtn: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#38BDF8',
    borderTopWidth: 1.2,
    borderTopColor: 'rgba(255, 255, 255, 0.55)',
    borderBottomWidth: 2.5,
    borderBottomColor: '#0369A1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewAudioLoading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 2,
  },
  previewAudioHint: { color: '#94A3B8', fontSize: 11, marginTop: 2 },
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
    borderRadius: 16,
    backgroundColor: '#38BDF8',
    borderTopWidth: 1.2,
    borderTopColor: 'rgba(255, 255, 255, 0.55)',
    borderBottomWidth: 2.5,
    borderBottomColor: '#0369A1',
  },
  shareBtnText: { color: '#04101E', fontSize: 12.5, fontWeight: '800' },
  removeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 11,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.45)',
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
  },
  removeBtnText: { color: '#FCA5A5', fontSize: 12.5, fontWeight: '800' },
  openBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: '#34D399',
    borderTopWidth: 1.2,
    borderTopColor: 'rgba(255, 255, 255, 0.5)',
    borderBottomWidth: 2.5,
    borderBottomColor: '#059669',
  },
  openBtnText: { color: '#04101E', fontSize: 12.5, fontWeight: '800' },
  previewTextBox: { width: '100%', height: 360, maxHeight: '100%', borderRadius: 16, backgroundColor: '#0A0E1B', padding: 12 },
  previewTextScroll: { flex: 1 },
  previewText: { color: '#CBD5E1', fontSize: 12, lineHeight: 18 },
  previewNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 14,
    marginBottom: 8,
  },
  previewNavBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 16,
    backgroundColor: '#182038',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  previewNavBtnDisabled: {
    backgroundColor: 'rgba(24, 32, 56, 0.45)',
    borderColor: 'rgba(255, 255, 255, 0.05)',
  },
  previewNavText: { color: '#E2E8F0', fontSize: 13.5, fontWeight: '700' },
  previewNavTextDisabled: { color: '#475569' },
  addMenuCard: {
    padding: 18,
    gap: 10,
  },
  addMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
  },
  addMenuIcon: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addMenuTitle: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '700' },
  addMenuDesc: { color: '#94A3B8', fontSize: 11, marginTop: 2 },
});
