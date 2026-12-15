import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { HIT_SLOP } from '../theme/touch';
import {
  backupItems,
  connectDesktop,
  getDeviceName,
  itemSignature,
  loadDoneMap,
  normalizeServerUrl,
  saveConnection,
  saveDoneMap,
} from '../lib/pcBackup';
import { prettySize } from '../lib/phoneFiles';

export default function PcBackupModal({ visible, items, onClose }) {
  const [url, setUrl] = useState('');
  const [code, setCode] = useState('');
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);
  const abortRef = useRef(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const list = useMemo(() => (Array.isArray(items) ? items : []), [items]);
  const totalBytes = useMemo(
    () => list.reduce((sum, item) => sum + (Number(item.size) || 0), 0),
    [list]
  );

  const resetTransient = () => {
    setError('');
    setProgress(null);
    setResult(null);
  };

  const handleClose = () => {
    // Close and cancel even while an upload is running.
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    resetTransient();
    setInfo(null);
    setCode('');
    onClose?.();
  };

  const onConnect = async () => {
    resetTransient();
    const cleanUrl = normalizeServerUrl(url);
    if (!cleanUrl) {
      setError('Enter the PC address shown in the desktop app.');
      return;
    }
    if (!/^\d{6}$/.test(code.trim())) {
      setError('Enter the 6 digit pair code.');
      return;
    }
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    setBusy(true);
    try {
      const res = await connectDesktop(cleanUrl, code.trim(), { signal: controller.signal });
      if (controller.signal.aborted) return;
      await saveConnection(res);
      if (controller.signal.aborted) return;
      setUrl(cleanUrl);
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

  const onBackup = async () => {
    if (!info || busy) return;
    if (!list.length) {
      setError('No files to back up.');
      return;
    }
    resetTransient();
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    setBusy(true);
    setProgress({ current: 0, total: list.length, uploaded: 0, skipped: 0, failed: 0 });
    try {
      // Check the PC again before uploading. The address can change after a
      // router or PC restart, and the PC app may have been closed.
      let live;
      try {
        live = await connectDesktop(info.url, info.pairCode, { signal: controller.signal });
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

      const done = await loadDoneMap();
      const res = await backupItems({
        url: live.url,
        pairCode: live.pairCode,
        items: list,
        deviceName: getDeviceName(),
        signal: controller.signal,
        onProgress: (p) => setProgress(p),
        onItemDone: (item) => {
          done[itemSignature(item, live)] = Date.now();
        },
      });
      await saveDoneMap(done);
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
                <Text style={styles.subtitle}>Send files to your PC over Wi-Fi</Text>
              </View>
            </View>
            <TouchableOpacity onPress={handleClose} hitSlop={HIT_SLOP} activeOpacity={0.8}>
              <Ionicons name="close" size={22} color="#E2E8F0" />
            </TouchableOpacity>
          </View>

          {!info ? (
            <View style={styles.body}>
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

              <TouchableOpacity
                style={[styles.primaryBtn, busy && styles.btnDisabled]}
                onPress={onConnect}
                activeOpacity={0.85}
                disabled={busy}
              >
                {busy ? (
                  <ActivityIndicator color="#0B1220" size="small" />
                ) : (
                  <Text style={styles.primaryBtnText}>Connect</Text>
                )}
              </TouchableOpacity>

              <Text style={styles.hint}>
                Open PC Claude Backup on your PC. The address and pair code are shown on its home screen.
                Keep the phone and PC on the same Wi-Fi.
              </Text>
            </View>
          ) : (
            <View style={styles.body}>
              <View style={styles.connectedBox}>
                <View style={styles.connectedRow}>
                  <Ionicons name="checkmark-circle" size={18} color="#34D399" />
                  <Text style={styles.connectedName} numberOfLines={1}>
                    {info.hostName || 'PC'}
                  </Text>
                </View>
                <Text style={styles.connectedMeta} numberOfLines={1}>{info.url}</Text>
                <Text style={styles.connectedMeta} numberOfLines={2}>
                  {info.receiveDir || 'PC backup folder'}
                </Text>
                <Text style={styles.autoText}>
                  Auto backup is on. New files upload when the app opens.
                </Text>
              </View>

              <View style={styles.summaryRow}>
                <Text style={styles.summaryText}>{list.length} files ready</Text>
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

              <View style={styles.actions}>
                <TouchableOpacity
                  style={[styles.primaryBtn, styles.flex1, (!list.length || busy) && styles.btnDisabled]}
                  onPress={onBackup}
                  activeOpacity={0.85}
                  disabled={!list.length || busy}
                >
                  {busy ? (
                    <ActivityIndicator color="#0B1220" size="small" />
                  ) : (
                    <Text style={styles.primaryBtnText}>
                      {result ? 'Backup again' : `Backup ${list.length} files`}
                    </Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.ghostBtn, busy && styles.btnDisabled]}
                  onPress={() => {
                    resetTransient();
                    setInfo(null);
                  }}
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
    maxHeight: '90%',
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
  autoText: { color: '#7DD3FC', fontSize: 10.5, fontWeight: '700', marginTop: 4 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 },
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
  actions: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  flex1: { flex: 1 },
  ghostBtn: {
    marginTop: 14,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.35)',
  },
  ghostBtnText: { color: '#7DD3FC', fontSize: 12, fontWeight: '800' },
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
