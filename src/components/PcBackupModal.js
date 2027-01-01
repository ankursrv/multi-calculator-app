import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { HIT_SLOP } from '../theme/touch';
import { ClayCyanSurface, ClayInset, ClaySurface } from './ClayBox';
import PcSyncPill from './PcSyncPill';
import {
  backupItems,
  clearConnection,
  connectDesktop,
  DEFAULT_BACKUP_PREFS,
  isItemBackedUp,
  loadBackupPrefs,
  loadConnection,
  loadDeviceName,
  loadDoneMap,
  markItemBackedUp,
  normalizeServerUrl,
  pairDesktop,
  saveBackupPrefs,
  saveConnection,
  saveDeviceName,
  saveDoneMap,
} from '../lib/pcBackup';
import { syncBackgroundTaskRegistration } from '../lib/pcBackgroundTask';
import { prettySize } from '../lib/phoneFiles';

export default function PcBackupModal({ visible, items, onClose, onBackupDone }) {
  const [url, setUrl] = useState('');
  const [code, setCode] = useState('');
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [checkingSaved, setCheckingSaved] = useState(false);
  const [pcOnline, setPcOnline] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);
  const [scope, setScope] = useState('pending'); // 'pending' | 'all'
  const [doneMap, setDoneMap] = useState({});
  const [prefs, setPrefs] = useState(DEFAULT_BACKUP_PREFS);
  const [deviceName, setDeviceName] = useState('');
  const [deviceSavedHint, setDeviceSavedHint] = useState(false);
  const [deviceEditing, setDeviceEditing] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const abortRef = useRef(null);
  const backupAbortRef = useRef(null);
  const scanLockRef = useRef(false);

  useEffect(() => () => abortRef.current?.abort(), []);

  // Auto-load saved connection, doneMap & preferences whenever modal opens.
  useEffect(() => {
    if (!visible) return undefined;
    let active = true;
    scanLockRef.current = false;

    const timer = setTimeout(async () => {
      if (!active) return;
      setError('');
      if (!backupAbortRef.current) {
        setProgress(null);
        setResult(null);
      }
      setScannerOpen(false);
      setDeviceEditing(false);
      const [saved, done, loadedPrefs, loadedDeviceName] = await Promise.all([
        loadConnection(),
        loadDoneMap(),
        loadBackupPrefs(),
        loadDeviceName(),
      ]);
      if (!active) return;
      setDoneMap(done || {});
      setPrefs(loadedPrefs || DEFAULT_BACKUP_PREFS);
      setDeviceName(loadedDeviceName || '');
      setDeviceSavedHint(!!loadedDeviceName);
      if (saved && saved.url) {
        setUrl(saved.url);
        setCode(saved.pairCode || '');
        setCheckingSaved(true);
        try {
          const live = await connectDesktop(saved, { timeoutMs: 4000 });
          await saveConnection(live);
          if (active) {
            setInfo(live);
            setPcOnline(true);
          }
        } catch (err) {
          if (active) {
            setPcOnline(false);
            const msg = String(err?.message || '');
            if (/disconnected|pair code|pair again/i.test(msg)) {
              await clearConnection();
              setInfo(null);
              setError(msg);
            } else {
              setInfo(saved);
              setError(`${saved.hostName || 'PC'} is currently offline. Open CloudVault PC on your PC.`);
            }
          }
        } finally {
          if (active) setCheckingSaved(false);
        }
      } else {
        setInfo(null);
        setPcOnline(false);
      }
    }, 0);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [visible]);

  const list = useMemo(() => (Array.isArray(items) ? items : []), [items]);
  const pendingList = useMemo(() => {
    if (!info) return list;
    return list.filter((item) => !isItemBackedUp(item, info, doneMap));
  }, [list, info, doneMap]);

  const targetList = scope === 'all' ? list : pendingList;
  const totalBytes = useMemo(
    () => targetList.reduce((sum, item) => sum + (Number(item.size) || 0), 0),
    [targetList]
  );

  const resetTransient = () => {
    setError('');
    setProgress(null);
    setResult(null);
  };

  const handleClose = () => {
    // Closing only hides the popup. A running backup keeps going in the
    // background (its controller lives in backupAbortRef); pairing/scan
    // attempts are still cancelled via abortRef.
    abortRef.current?.abort();
    abortRef.current = null;
    setScannerOpen(false);
    if (!backupAbortRef.current) {
      setBusy(false);
      resetTransient();
    }
    onClose?.();
  };

  const performPair = async (targetUrl, targetCode, hostUrl = '') => {
    resetTransient();
    const cleanUrl = normalizeServerUrl(targetUrl);
    if (!cleanUrl) {
      setError('Enter the PC address shown in the desktop app.');
      return;
    }
    if (!/^\d{6}$/.test(String(targetCode || '').trim())) {
      setError('Enter the 6 digit pair code.');
      return;
    }
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    setBusy(true);
    try {
      await saveDeviceName(deviceName);
      const res = await pairDesktop(cleanUrl, String(targetCode).trim(), {
        hostUrl,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      await saveConnection(res);
      if (controller.signal.aborted) return;
      setUrl(res.url || cleanUrl);
      setCode(String(targetCode).trim());
      setInfo(res);
      setPcOnline(true);
    } catch (err) {
      if (controller.signal.aborted) return;
      setInfo(null);
      setPcOnline(false);
      setError(err?.message || 'PC not found.');
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setBusy(false);
      }
    }
  };

  const onConnect = () => performPair(url, code);

  const openQrScanner = async () => {
    setError('');
    if (!cameraPermission?.granted) {
      const res = await requestCameraPermission();
      if (!res?.granted) {
        setError('Camera permission is required to scan the PC QR code.');
        return;
      }
    }
    scanLockRef.current = false;
    setScannerOpen(true);
  };

  const onQrScanned = ({ data }) => {
    if (scanLockRef.current) return;
    scanLockRef.current = true;
    setScannerOpen(false);
    try {
      const parsed = JSON.parse(String(data || '{}'));
      if (parsed && parsed.url && parsed.code) {
        setUrl(String(parsed.url));
        setCode(String(parsed.code));
        performPair(parsed.url, parsed.code, parsed.hostUrl || '');
        return;
      }
    } catch {
      // fall through
    }
    setError('Invalid QR code. Scan the QR shown in PC Cloud Backup.');
  };

  const onBackup = async () => {
    if (!info || busy) return;
    if (!targetList.length) {
      setError(scope === 'pending' ? 'All files are already backed up to this PC!' : 'No files to back up.');
      return;
    }
    resetTransient();
    const controller = new AbortController();
    backupAbortRef.current?.abort();
    backupAbortRef.current = controller;
    setBusy(true);
    setProgress({ current: 0, total: targetList.length, uploaded: 0, skipped: 0, failed: 0 });
    try {
      let live;
      try {
        live = await connectDesktop(info, { signal: controller.signal });
      } catch (err) {
        if (controller.signal.aborted) return;
        setPcOnline(false);
        setProgress(null);
        setError(err?.message || 'PC is not answering.');
        return;
      }
      if (controller.signal.aborted) return;
      await saveConnection(live);
      if (controller.signal.aborted) return;
      setInfo(live);
      setPcOnline(true);

      const activeName = await saveDeviceName(deviceName);
      const done = await loadDoneMap();
      const res = await backupItems({
        connection: live,
        items: targetList,
        deviceName: activeName,
        signal: controller.signal,
        onProgress: (p) => setProgress(p),
        onItemDone: (item) => {
          markItemBackedUp(done, item, live);
        },
      });
      await saveDoneMap(done);
      setDoneMap({ ...done });
      onBackupDone?.();
      if (controller.signal.aborted) return;
      setResult(res);
      if (res.failed > 0 && res.lastError) setError(res.lastError);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err?.message || 'Backup failed.');
    } finally {
      if (backupAbortRef.current === controller) {
        backupAbortRef.current = null;
        setBusy(false);
      }
    }
  };

  const updatePref = async (patch) => {
    const next = await saveBackupPrefs({ ...prefs, ...patch });
    setPrefs(next);
    await syncBackgroundTaskRegistration(!!(next.autoBackupEnabled && next.backgroundSyncEnabled));
  };

  const onSwitchPc = async () => {
    resetTransient();
    await clearConnection();
    setInfo(null);
    setCode('');
  };

  const percent = progress && progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;
  const modalPillState = busy ? 'syncing' : pcOnline ? 'live' : 'offline';

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={handleClose}>
      <View style={styles.backdrop}>
        <SafeAreaView style={styles.safeWrap} edges={['top', 'bottom']}>
          <ClaySurface radius={28} wrapperStyle={styles.cardWrap} style={styles.card}>
          <View style={styles.head}>
            <View style={styles.headLeft}>
              <ClayCyanSurface radius={14} style={styles.headIcon}>
                <MaterialCommunityIcons name="cloud-upload-outline" size={20} color="#04101E" />
              </ClayCyanSurface>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>Backup to PC</Text>
                <Text style={styles.subtitle}>Personal Wi-Fi Cloud Drive</Text>
              </View>
            </View>
            <TouchableOpacity onPress={handleClose} hitSlop={HIT_SLOP} activeOpacity={0.8}>
              <ClaySurface small radius={15} style={styles.closeCircle}>
                <Ionicons name="close" size={17} color="#CBD5E1" />
              </ClaySurface>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.scrollBody} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
            {scannerOpen ? (
              <View style={styles.scannerBox}>
                <CameraView
                  style={styles.camera}
                  facing="back"
                  barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                  onBarcodeScanned={onQrScanned}
                />
                <Text style={styles.scannerHint}>
                  Point your camera at the QR code shown in CloudVault PC.
                </Text>
                <TouchableOpacity onPress={() => setScannerOpen(false)} activeOpacity={0.85}>
                  <ClaySurface small radius={16} style={styles.ghostBtn}>
                    <Text style={styles.ghostBtnText}>Cancel scan</Text>
                  </ClaySurface>
                </TouchableOpacity>
              </View>
            ) : !info ? (
              <View style={styles.body}>
                <TouchableOpacity onPress={openQrScanner} activeOpacity={0.85} disabled={busy}>
                  <ClayCyanSurface radius={18} disabled={busy} style={styles.qrScanBtn}>
                    <Ionicons name="qr-code-outline" size={18} color="#04101E" />
                    <Text style={styles.qrScanBtnText}>Scan QR Code from PC</Text>
                  </ClayCyanSurface>
                </TouchableOpacity>

                <Text style={styles.orDivider}>or enter manually</Text>

                <Text style={styles.label}>PC address</Text>
                <ClayInset radius={14} style={styles.inputWrap}>
                  <TextInput
                    style={styles.input}
                    value={url}
                    onChangeText={setUrl}
                    placeholder="http://192.168.1.5:47800"
                    placeholderTextColor="#475569"
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    editable={!busy}
                  />
                </ClayInset>

                <View style={styles.pairRow}>
                  <View style={styles.pairCodeCol}>
                    <Text style={styles.label}>Pair code</Text>
                    <ClayInset radius={14} style={styles.inputWrap}>
                      <TextInput
                        style={styles.input}
                        value={code}
                        onChangeText={(v) => setCode(v.replace(/[^0-9]/g, '').slice(0, 6))}
                        placeholder="6 digit code"
                        placeholderTextColor="#475569"
                        keyboardType="number-pad"
                        maxLength={6}
                        editable={!busy}
                      />
                    </ClayInset>
                  </View>
                  <View style={styles.pairDeviceCol}>
                    <Text style={styles.label} numberOfLines={1}>Phone folder on PC</Text>
                    <ClayInset radius={14} style={styles.inputWrap}>
                      <TextInput
                        style={styles.input}
                        value={deviceName}
                        onChangeText={(v) => {
                          setDeviceName(v);
                          setDeviceSavedHint(false);
                        }}
                        placeholder="e.g. Vivo V29"
                        placeholderTextColor="#475569"
                        maxLength={50}
                        editable={!busy}
                      />
                    </ClayInset>
                  </View>
                </View>

                <TouchableOpacity onPress={onConnect} activeOpacity={0.85} disabled={busy} style={styles.primaryWrap}>
                  <ClayCyanSurface radius={18} disabled={busy} style={styles.primaryBtn}>
                    {busy ? (
                      <ActivityIndicator color="#04101E" size="small" />
                    ) : (
                      <Text style={styles.primaryBtnText}>Connect &amp; Trust PC</Text>
                    )}
                  </ClayCyanSurface>
                </TouchableOpacity>

                <Text style={styles.hint}>
                  Open CloudVault PC on your PC and connect both devices to the same Wi-Fi.
                </Text>
              </View>
            ) : (
              <View style={styles.body}>
                <ClayInset
                  radius={20}
                  style={[styles.connectedBox, modalPillState === 'offline' && styles.connectedBoxOffline]}
                >
                  <View style={styles.connectedHead}>
                    <PcSyncPill state={modalPillState} fullWidth />
                    {checkingSaved ? <ActivityIndicator size="small" color="#67E8F9" /> : null}
                  </View>
                  <Text style={styles.connectedName} numberOfLines={1}>
                    {info.hostName || 'PC'} · {modalPillState === 'syncing' ? 'Syncing' : pcOnline ? 'Online' : 'Offline'}
                  </Text>
                  <Text style={styles.connectedMeta} numberOfLines={1}>{info.url}</Text>
                  <Text style={styles.connectedMeta} numberOfLines={2}>
                    {info.receiveDir || 'PC backup folder'}
                  </Text>
                </ClayInset>

                <View style={styles.deviceRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Folder name on PC</Text>
                    <ClayInset radius={14} style={styles.deviceNameInputWrap}>
                      <TextInput
                        style={[styles.input, styles.deviceNameInput]}
                        value={deviceName}
                        onChangeText={setDeviceName}
                        placeholder="e.g. Vivo V29 or Oppo Reno"
                        placeholderTextColor="#475569"
                        maxLength={50}
                        editable={!busy && (!deviceSavedHint || deviceEditing)}
                      />
                      {deviceSavedHint && !deviceEditing ? (
                        <TouchableOpacity
                          onPress={() => setDeviceEditing(true)}
                          hitSlop={HIT_SLOP}
                          activeOpacity={0.8}
                          accessibilityRole="button"
                          accessibilityLabel="Edit saved folder name"
                        >
                          <Ionicons name="create-outline" size={18} color="#67E8F9" />
                        </TouchableOpacity>
                      ) : null}
                    </ClayInset>
                  </View>
                  <TouchableOpacity
                    onPress={async () => {
                      const savedName = await saveDeviceName(deviceName);
                      setDeviceName(savedName);
                      setDeviceSavedHint(true);
                      setDeviceEditing(false);
                      if (info?.url && info?.pairCode) {
                        pairDesktop(info.url, info.pairCode, { hostUrl: info.hostUrl || '' }).catch(() => {});
                      }
                    }}
                    activeOpacity={0.85}
                    disabled={busy || (deviceSavedHint && !deviceEditing)}
                  >
                    <ClaySurface
                      small
                      radius={14}
                      style={[
                        styles.saveNameBtn,
                        (busy || (deviceSavedHint && !deviceEditing)) && styles.btnDisabled,
                      ]}
                    >
                      <Text style={styles.saveNameBtnText}>
                        {deviceSavedHint ? (deviceEditing ? 'Update' : 'Saved') : 'Save'}
                      </Text>
                    </ClaySurface>
                  </TouchableOpacity>
                </View>

                <ClayInset radius={999} style={styles.scopeRow}>
                  <TouchableOpacity
                    style={styles.flex1}
                    onPress={() => setScope('pending')}
                    disabled={busy}
                    activeOpacity={0.85}
                  >
                    {scope === 'pending' ? (
                      <ClayCyanSurface radius={999} style={styles.scopeChip}>
                        <Text style={styles.scopeTextActive}>New only ({pendingList.length})</Text>
                      </ClayCyanSurface>
                    ) : (
                      <View style={styles.scopeChip}>
                        <Text style={styles.scopeText}>New only ({pendingList.length})</Text>
                      </View>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.flex1}
                    onPress={() => setScope('all')}
                    disabled={busy}
                    activeOpacity={0.85}
                  >
                    {scope === 'all' ? (
                      <ClayCyanSurface radius={999} style={styles.scopeChip}>
                        <Text style={styles.scopeTextActive}>Verify all ({list.length})</Text>
                      </ClayCyanSurface>
                    ) : (
                      <View style={styles.scopeChip}>
                        <Text style={styles.scopeText}>Verify all ({list.length})</Text>
                      </View>
                    )}
                  </TouchableOpacity>
                </ClayInset>

                <View style={styles.summaryRow}>
                  <Text style={styles.summaryText}>
                    {targetList.length === 0 ? 'Everything is backed up' : `${targetList.length} files to backup`}
                  </Text>
                  {totalBytes > 0 ? <Text style={styles.summaryText}>{prettySize(totalBytes)}</Text> : null}
                </View>

                {progress ? (
                  <View style={styles.progressBox}>
                    <View style={styles.progressHead}>
                      <Text style={styles.progressText} numberOfLines={1}>
                        {progress.item ? progress.item.name : 'Finishing...'}
                      </Text>
                      <Text style={styles.progressCount}>
                        {progress.current}/{progress.total}
                      </Text>
                    </View>
                    <ClayInset radius={999} style={styles.progressTrack}>
                      <View style={[styles.progressFill, { width: `${percent}%` }]} />
                    </ClayInset>
                    <Text style={styles.progressMeta}>
                      Saved {progress.uploaded} · Skipped {progress.skipped} · Failed {progress.failed}
                    </Text>
                  </View>
                ) : null}

                {result ? (
                  <ClayInset radius={16} style={styles.resultBox}>
                    <Text style={styles.resultTitle}>Backup complete</Text>
                    <Text style={styles.resultText}>
                      Saved {result.uploaded} · Already on PC {result.skipped} · Failed {result.failed}
                    </Text>
                  </ClayInset>
                ) : null}

                <ClayInset radius={18} style={styles.prefsBox}>
                  <View style={styles.prefRow}>
                    <Text style={styles.prefLabel}>Auto-backup on app open</Text>
                    <Switch
                      value={prefs.autoBackupEnabled}
                      onValueChange={(val) => updatePref({ autoBackupEnabled: val })}
                      trackColor={{ false: '#1E293B', true: '#0284C7' }}
                      thumbColor={prefs.autoBackupEnabled ? '#38BDF8' : '#94A3B8'}
                    />
                  </View>
                  <View style={styles.prefRow}>
                    <Text style={styles.prefLabel}>Background sync (when app closed)</Text>
                    <Switch
                      value={prefs.backgroundSyncEnabled}
                      onValueChange={(val) => updatePref({ backgroundSyncEnabled: val })}
                      trackColor={{ false: '#1E293B', true: '#0284C7' }}
                      thumbColor={prefs.backgroundSyncEnabled ? '#38BDF8' : '#94A3B8'}
                    />
                  </View>
                  <View style={styles.prefRow}>
                    <Text style={styles.prefLabel}>Include videos in auto-backup</Text>
                    <Switch
                      value={prefs.includeVideosInAuto}
                      onValueChange={(val) => updatePref({ includeVideosInAuto: val })}
                      trackColor={{ false: '#1E293B', true: '#0284C7' }}
                      thumbColor={prefs.includeVideosInAuto ? '#38BDF8' : '#94A3B8'}
                    />
                  </View>
                </ClayInset>

                <View style={styles.actions}>
                  <TouchableOpacity
                    style={styles.equalBtn}
                    onPress={onBackup}
                    activeOpacity={0.85}
                    disabled={!targetList.length || busy}
                  >
                    <ClayCyanSurface radius={18} disabled={!targetList.length || busy} wrapperStyle={styles.equalBtn} style={styles.primaryBtn}>
                      {busy ? (
                        <ActivityIndicator color="#04101E" size="small" />
                      ) : (
                        <Text style={styles.primaryBtnText}>
                          {targetList.length === 0 ? 'All Synced' : `Backup ${targetList.length} files`}
                        </Text>
                      )}
                    </ClayCyanSurface>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.equalBtn}
                    onPress={onSwitchPc}
                    activeOpacity={0.85}
                    disabled={busy}
                  >
                    <ClaySurface small radius={16} wrapperStyle={styles.equalBtn} style={[styles.ghostBtn, busy && styles.btnDisabled]}>
                      <Text style={styles.ghostBtnText}>Change PC</Text>
                    </ClaySurface>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={15} color="#FCA5A5" />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}
          </ScrollView>
          </ClaySurface>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(4, 7, 16, 0.84)',
    justifyContent: 'center',
    padding: 16,
  },
  safeWrap: {
    width: '100%',
    maxHeight: '92%',
    flexShrink: 1,
    justifyContent: 'center',
  },
  cardWrap: {
    width: '100%',
    maxHeight: '100%',
    flexShrink: 1,
  },
  card: {
    padding: 0,
    flexShrink: 1,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 14,
    backgroundColor: 'rgba(11, 15, 29, 0.78)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.09)',
  },
  scrollBody: { flexGrow: 0 },
  scrollContent: { padding: 18 },
  pairRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  pairCodeCol: { flex: 0.85 },
  pairDeviceCol: { flex: 1.15 },
  headLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  headIcon: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeCircle: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  subtitle: { color: '#94A3B8', fontSize: 11, marginTop: 2 },
  body: { gap: 4 },
  qrScanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
  },
  qrScanBtnText: { color: '#04101E', fontSize: 13, fontWeight: '800' },
  orDivider: {
    color: '#64748B',
    fontSize: 11,
    textAlign: 'center',
    marginVertical: 10,
    fontWeight: '700',
  },
  scannerBox: { gap: 10, alignItems: 'center' },
  camera: { width: '100%', height: 260, borderRadius: 18, overflow: 'hidden' },
  scannerHint: { color: '#94A3B8', fontSize: 11.5, textAlign: 'center' },
  label: { color: '#67E8F9', fontSize: 11, fontWeight: '700', marginBottom: 6 },
  inputWrap: { paddingHorizontal: 12, paddingVertical: 2 },
  deviceNameInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 2,
  },
  deviceNameInput: { flex: 1 },
  input: {
    paddingVertical: 9,
    color: '#E2E8F0',
    fontSize: 13,
  },
  primaryWrap: { marginTop: 14 },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    minHeight: 44,
  },
  primaryBtnText: { color: '#04101E', fontSize: 13, fontWeight: '800' },
  btnDisabled: { opacity: 0.55 },
  hint: { color: '#64748B', fontSize: 11, lineHeight: 16, marginTop: 12 },
  connectedBox: {
    padding: 12,
    gap: 6,
  },
  connectedBoxOffline: {
    borderBottomColor: 'rgba(251, 191, 36, 0.25)',
  },
  connectedHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  connectedName: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '700' },
  connectedMeta: { color: '#94A3B8', fontSize: 10.5, lineHeight: 15 },
  scopeRow: { flexDirection: 'row', gap: 6, marginTop: 12, padding: 5 },
  scopeChip: {
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 999,
    alignItems: 'center',
  },
  scopeText: { color: '#94A3B8', fontSize: 11.5, fontWeight: '600' },
  scopeTextActive: { color: '#04101E', fontSize: 11.5, fontWeight: '700' },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 },
  summaryText: { color: '#CBD5E1', fontSize: 12, fontWeight: '700' },
  progressBox: { marginTop: 12, gap: 6 },
  progressHead: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  progressText: { color: '#CBD5E1', fontSize: 11, flex: 1 },
  progressCount: { color: '#67E8F9', fontSize: 11, fontWeight: '800' },
  progressTrack: {
    height: 8,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: 999, backgroundColor: '#38BDF8' },
  progressMeta: { color: '#94A3B8', fontSize: 10.5 },
  resultBox: {
    marginTop: 12,
    padding: 12,
  },
  resultTitle: { color: '#67E8F9', fontSize: 12.5, fontWeight: '800' },
  resultText: { color: '#94A3B8', fontSize: 11, marginTop: 3 },
  prefsBox: {
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  prefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  prefLabel: { color: '#CBD5E1', fontSize: 11.5, fontWeight: '600', flex: 1, paddingRight: 8 },
  actions: { flexDirection: 'row', gap: 8, alignItems: 'stretch', marginTop: 14 },
  flex1: { flex: 1 },
  equalBtn: { flex: 1 },
  ghostBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    minHeight: 44,
  },
  ghostBtnText: { color: '#67E8F9', fontSize: 13, fontWeight: '800' },
  deviceRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 12 },
  saveNameBtn: {
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  saveNameBtnText: { color: '#67E8F9', fontSize: 12, fontWeight: '700' },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 12,
    padding: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.3)',
  },
  errorText: { flex: 1, color: '#FCA5A5', fontSize: 11, lineHeight: 15 },
});
