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
import {
  backupItems,
  clearConnection,
  connectDesktop,
  DEFAULT_BACKUP_PREFS,
  isItemBackedUp,
  itemSignature,
  loadBackupPrefs,
  loadConnection,
  loadDeviceName,
  loadDoneMap,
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
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);
  const [scope, setScope] = useState('pending'); // 'pending' | 'all'
  const [doneMap, setDoneMap] = useState({});
  const [prefs, setPrefs] = useState(DEFAULT_BACKUP_PREFS);
  const [deviceName, setDeviceName] = useState('');
  const [deviceSavedHint, setDeviceSavedHint] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const abortRef = useRef(null);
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
      setProgress(null);
      setResult(null);
      setScannerOpen(false);
      setDeviceSavedHint(false);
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
      if (saved && saved.url) {
        setUrl(saved.url);
        setCode(saved.pairCode || '');
        setCheckingSaved(true);
        try {
          const live = await connectDesktop(saved, { timeoutMs: 4000 });
          await saveConnection(live);
          if (active) setInfo(live);
        } catch (err) {
          if (active) {
            const msg = String(err?.message || '');
            if (/disconnected|pair code|pair again/i.test(msg)) {
              await clearConnection();
              setInfo(null);
              setError(msg);
            } else {
              setInfo(saved);
              setError(`${saved.hostName || 'PC'} is currently offline. Open PC Cloud Backup on your PC.`);
            }
          }
        } finally {
          if (active) setCheckingSaved(false);
        }
      } else {
        setInfo(null);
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
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setScannerOpen(false);
    resetTransient();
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
    } catch (err) {
      if (controller.signal.aborted) return;
      setInfo(null);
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
    abortRef.current?.abort();
    abortRef.current = controller;
    setBusy(true);
    setProgress({ current: 0, total: targetList.length, uploaded: 0, skipped: 0, failed: 0 });
    try {
      let live;
      try {
        live = await connectDesktop(info, { signal: controller.signal });
      } catch (err) {
        if (controller.signal.aborted) return;
        setProgress(null);
        setError(err?.message || 'PC is not answering.');
        return;
      }
      if (controller.signal.aborted) return;
      await saveConnection(live);
      if (controller.signal.aborted) return;
      setInfo(live);

      const activeName = await saveDeviceName(deviceName);
      const done = await loadDoneMap();
      const res = await backupItems({
        connection: live,
        items: targetList,
        deviceName: activeName,
        signal: controller.signal,
        onProgress: (p) => setProgress(p),
        onItemDone: (item) => {
          done[itemSignature(item, live)] = Date.now();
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
      if (abortRef.current === controller) {
        abortRef.current = null;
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

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <View style={styles.backdrop}>
        <SafeAreaView style={styles.card} edges={['top', 'bottom']}>
          <View style={styles.head}>
            <View style={styles.headLeft}>
              <MaterialCommunityIcons name="cloud-upload-outline" size={20} color="#7DD3FC" />
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>Backup to PC</Text>
                <Text style={styles.subtitle}>Personal Wi-Fi Cloud Drive</Text>
              </View>
            </View>
            <TouchableOpacity onPress={handleClose} hitSlop={HIT_SLOP} activeOpacity={0.8}>
              <Ionicons name="close" size={22} color="#E2E8F0" />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            {scannerOpen ? (
              <View style={styles.scannerBox}>
                <CameraView
                  style={styles.camera}
                  facing="back"
                  barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                  onBarcodeScanned={onQrScanned}
                />
                <Text style={styles.scannerHint}>
                  Point your camera at the QR code shown in PC Cloud Backup.
                </Text>
                <TouchableOpacity style={styles.ghostBtn} onPress={() => setScannerOpen(false)} activeOpacity={0.85}>
                  <Text style={styles.ghostBtnText}>Cancel scan</Text>
                </TouchableOpacity>
              </View>
            ) : !info ? (
              <View style={styles.body}>
                <TouchableOpacity
                  style={styles.qrScanBtn}
                  onPress={openQrScanner}
                  activeOpacity={0.85}
                  disabled={busy}
                >
                  <Ionicons name="qr-code-outline" size={18} color="#0B1220" />
                  <Text style={styles.qrScanBtnText}>Scan QR Code from PC</Text>
                </TouchableOpacity>

                <Text style={styles.orDivider}>or enter manually</Text>

                <Text style={styles.label}>PC address</Text>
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

                <Text style={[styles.label, { marginTop: 12 }]}>Pair code</Text>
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

                <Text style={[styles.label, { marginTop: 12 }]}>Phone folder name on PC</Text>
                <TextInput
                  style={styles.input}
                  value={deviceName}
                  onChangeText={(v) => {
                    setDeviceName(v);
                    setDeviceSavedHint(false);
                  }}
                  placeholder="e.g. Vivo V29 or Oppo Reno"
                  placeholderTextColor="#475569"
                  maxLength={50}
                  editable={!busy}
                />

                <TouchableOpacity
                  style={[styles.primaryBtn, busy && styles.btnDisabled]}
                  onPress={onConnect}
                  activeOpacity={0.85}
                  disabled={busy}
                >
                  {busy ? (
                    <ActivityIndicator color="#0B1220" size="small" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Connect &amp; Trust PC</Text>
                  )}
                </TouchableOpacity>

                <Text style={styles.hint}>
                  Open PC Cloud Backup on your PC and connect both devices to the same Wi-Fi.
                </Text>
              </View>
            ) : (
              <View style={styles.body}>
                <View style={styles.connectedBox}>
                  <View style={styles.connectedRow}>
                    {checkingSaved ? (
                      <ActivityIndicator size="small" color="#7DD3FC" />
                    ) : (
                      <Ionicons name="checkmark-circle" size={18} color="#34D399" />
                    )}
                    <Text style={styles.connectedName} numberOfLines={1}>
                      {info.hostName || 'PC'}
                    </Text>
                  </View>
                  <Text style={styles.connectedMeta} numberOfLines={1}>{info.url}</Text>
                  <Text style={styles.connectedMeta} numberOfLines={2}>
                    {info.receiveDir || 'PC backup folder'}
                  </Text>
                </View>

                <View style={styles.deviceRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Phone folder name on PC</Text>
                    <TextInput
                      style={styles.input}
                      value={deviceName}
                      onChangeText={(v) => {
                        setDeviceName(v);
                        setDeviceSavedHint(false);
                      }}
                      placeholder="e.g. Vivo V29 or Oppo Reno"
                      placeholderTextColor="#475569"
                      maxLength={50}
                      editable={!busy}
                    />
                  </View>
                  <TouchableOpacity
                    style={[styles.saveNameBtn, busy && styles.btnDisabled]}
                    onPress={async () => {
                      const savedName = await saveDeviceName(deviceName);
                      setDeviceName(savedName);
                      setDeviceSavedHint(true);
                      if (info?.url && info?.pairCode) {
                        pairDesktop(info.url, info.pairCode, { hostUrl: info.hostUrl || '' }).catch(() => {});
                      }
                    }}
                    activeOpacity={0.85}
                    disabled={busy}
                  >
                    <Text style={styles.saveNameBtnText}>{deviceSavedHint ? 'Saved' : 'Save'}</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.scopeRow}>
                  <TouchableOpacity
                    style={[styles.scopeChip, scope === 'pending' && styles.scopeChipActive]}
                    onPress={() => setScope('pending')}
                    disabled={busy}
                  >
                    <Text style={[styles.scopeText, scope === 'pending' && styles.scopeTextActive]}>
                      New only ({pendingList.length})
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.scopeChip, scope === 'all' && styles.scopeChipActive]}
                    onPress={() => setScope('all')}
                    disabled={busy}
                  >
                    <Text style={[styles.scopeText, scope === 'all' && styles.scopeTextActive]}>
                      Verify all ({list.length})
                    </Text>
                  </TouchableOpacity>
                </View>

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
                    <View style={styles.progressTrack}>
                      <View style={[styles.progressFill, { width: `${percent}%` }]} />
                    </View>
                    <Text style={styles.progressMeta}>
                      Saved {progress.uploaded} · Skipped {progress.skipped} · Failed {progress.failed}
                    </Text>
                  </View>
                ) : null}

                {result ? (
                  <View style={styles.resultBox}>
                    <Text style={styles.resultTitle}>Backup complete</Text>
                    <Text style={styles.resultText}>
                      Saved {result.uploaded} · Already on PC {result.skipped} · Failed {result.failed}
                    </Text>
                  </View>
                ) : null}

                <View style={styles.prefsBox}>
                  <View style={styles.prefRow}>
                    <Text style={styles.prefLabel}>Auto-backup on app open</Text>
                    <Switch
                      value={prefs.autoBackupEnabled}
                      onValueChange={(val) => updatePref({ autoBackupEnabled: val })}
                      trackColor={{ false: '#334155', true: '#0284C7' }}
                      thumbColor={prefs.autoBackupEnabled ? '#38BDF8' : '#94A3B8'}
                    />
                  </View>
                  <View style={styles.prefRow}>
                    <Text style={styles.prefLabel}>Background sync (when app closed)</Text>
                    <Switch
                      value={prefs.backgroundSyncEnabled}
                      onValueChange={(val) => updatePref({ backgroundSyncEnabled: val })}
                      trackColor={{ false: '#334155', true: '#0284C7' }}
                      thumbColor={prefs.backgroundSyncEnabled ? '#38BDF8' : '#94A3B8'}
                    />
                  </View>
                  <View style={styles.prefRow}>
                    <Text style={styles.prefLabel}>Include videos in auto-backup</Text>
                    <Switch
                      value={prefs.includeVideosInAuto}
                      onValueChange={(val) => updatePref({ includeVideosInAuto: val })}
                      trackColor={{ false: '#334155', true: '#0284C7' }}
                      thumbColor={prefs.includeVideosInAuto ? '#38BDF8' : '#94A3B8'}
                    />
                  </View>
                </View>

                <View style={styles.actions}>
                  <TouchableOpacity
                    style={[styles.primaryBtn, styles.flex1, (!targetList.length || busy) && styles.btnDisabled]}
                    onPress={onBackup}
                    activeOpacity={0.85}
                    disabled={!targetList.length || busy}
                  >
                    {busy ? (
                      <ActivityIndicator color="#0B1220" size="small" />
                    ) : (
                      <Text style={styles.primaryBtnText}>
                        {targetList.length === 0 ? 'All Synced' : `Backup ${targetList.length} files`}
                      </Text>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.ghostBtn, styles.switchBtn, busy && styles.btnDisabled]}
                    onPress={onSwitchPc}
                    activeOpacity={0.85}
                    disabled={busy}
                  >
                    <Text style={styles.ghostBtnText}>Change PC</Text>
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
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.92)',
    justifyContent: 'center',
    padding: 16,
  },
  card: {
    backgroundColor: '#0F172A',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.25)',
    maxHeight: '92%',
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 14,
  },
  headLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  title: { color: '#E2E8F0', fontSize: 15, fontWeight: '900' },
  subtitle: { color: '#94A3B8', fontSize: 11, marginTop: 2 },
  body: { gap: 4 },
  qrScanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#38BDF8',
  },
  qrScanBtnText: { color: '#0B1220', fontSize: 13, fontWeight: '900' },
  orDivider: {
    color: '#64748B',
    fontSize: 11,
    textAlign: 'center',
    marginVertical: 10,
    fontWeight: '700',
  },
  scannerBox: { gap: 10, alignItems: 'center' },
  camera: { width: '100%', height: 260, borderRadius: 14, overflow: 'hidden' },
  scannerHint: { color: '#94A3B8', fontSize: 11.5, textAlign: 'center' },
  label: { color: '#7DD3FC', fontSize: 11, fontWeight: '800', marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.28)',
    backgroundColor: 'rgba(2, 6, 23, 0.6)',
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#E2E8F0',
    fontSize: 13,
  },
  primaryBtn: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#38BDF8',
  },
  primaryBtnText: { color: '#0B1220', fontSize: 13, fontWeight: '900' },
  btnDisabled: { opacity: 0.55 },
  hint: { color: '#64748B', fontSize: 11, lineHeight: 16, marginTop: 12 },
  connectedBox: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(52, 211, 153, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.25)',
    gap: 4,
  },
  connectedRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  connectedName: { color: '#A7F3D0', fontSize: 13, fontWeight: '800', flex: 1 },
  connectedMeta: { color: '#94A3B8', fontSize: 10.5, lineHeight: 15 },
  scopeRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  scopeChip: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.25)',
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    alignItems: 'center',
  },
  scopeChipActive: { backgroundColor: 'rgba(56, 189, 248, 0.16)', borderColor: '#38BDF8' },
  scopeText: { color: '#94A3B8', fontSize: 11.5, fontWeight: '700' },
  scopeTextActive: { color: '#7DD3FC' },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  summaryText: { color: '#CBD5E1', fontSize: 12, fontWeight: '700' },
  progressBox: { marginTop: 12, gap: 6 },
  progressHead: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  progressText: { color: '#CBD5E1', fontSize: 11, flex: 1 },
  progressCount: { color: '#7DD3FC', fontSize: 11, fontWeight: '800' },
  progressTrack: {
    height: 7,
    borderRadius: 4,
    backgroundColor: 'rgba(30, 41, 59, 0.9)',
    overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: 4, backgroundColor: '#38BDF8' },
  progressMeta: { color: '#94A3B8', fontSize: 10.5 },
  resultBox: {
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(56, 189, 248, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.25)',
  },
  resultTitle: { color: '#E0F2FE', fontSize: 12.5, fontWeight: '900' },
  resultText: { color: '#94A3B8', fontSize: 11, marginTop: 3 },
  prefsBox: {
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: 'rgba(2, 6, 23, 0.45)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.14)',
  },
  prefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  prefLabel: { color: '#CBD5E1', fontSize: 11.5, fontWeight: '600', flex: 1, paddingRight: 8 },
  actions: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  flex1: { flex: 1 },
  ghostBtn: {
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.35)',
  },
  switchBtn: { marginTop: 14 },
  ghostBtnText: { color: '#7DD3FC', fontSize: 12, fontWeight: '800' },
  deviceRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 12 },
  saveNameBtn: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 11,
    backgroundColor: 'rgba(56, 189, 248, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.45)',
  },
  saveNameBtnText: { color: '#7DD3FC', fontSize: 12, fontWeight: '800' },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 12,
    padding: 10,
    borderRadius: 11,
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.3)',
  },
  errorText: { flex: 1, color: '#FCA5A5', fontSize: 11, lineHeight: 15 },
});
