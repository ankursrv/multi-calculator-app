import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Colors } from '../theme/colors';
import { HIT_SLOP } from '../theme/touch';
import { useAuth } from '../context/AuthContext';
import DrawerSlideModal from './DrawerSlideModal';
import webPrintHtml from '../utils/webPrintHtml';
import { fetchMarketOverview } from '../lib/stockMarketApi';
import { DEFAULT_RISK_CONFIG } from '../lib/technicalAnalysisEngine';
import {
  briefToHtml,
  buildMorningBrief,
  evaluateBriefPicks,
  istDate,
  istDateKey,
  loadBrief,
  loadPreviousBrief,
  saveBrief,
} from '../lib/morningBrief';
import {
  cancelMorningReminder,
  getReminderInfo,
  openNotificationSettings,
  REMINDER_HOUR,
  REMINDER_MINUTE,
  scheduleMorningReminder,
} from '../lib/morningBriefReminder';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatNextTrigger(ts) {
  if (!ts) return null;
  const d = istDate(new Date(ts));
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${hh}:${mm}`;
}

const TONE = {
  up: { color: '#34D399', bg: 'rgba(16, 185, 129, 0.14)', border: 'rgba(52, 211, 153, 0.35)' },
  down: { color: '#F87171', bg: 'rgba(239, 68, 68, 0.14)', border: 'rgba(239, 68, 68, 0.35)' },
  flat: { color: '#FBBF24', bg: 'rgba(245, 158, 11, 0.14)', border: 'rgba(245, 158, 11, 0.35)' },
};

function SignalPill({ label }) {
  const key = /BUY/i.test(label) ? 'up' : /SELL/i.test(label) ? 'down' : 'flat';
  const c = TONE[key];
  return (
    <View style={[styles.pill, { backgroundColor: c.bg, borderColor: c.border }]}>
      <Text style={[styles.pillText, { color: c.color }]}>{label}</Text>
    </View>
  );
}

function Card({ children, style }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

function Stat({ label, value, color }) {
  return (
    <View style={styles.statBox}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, color ? { color } : null]}>{value}</Text>
    </View>
  );
}

function SetupRow({ pick }) {
  const isBuy = /BUY/i.test(pick.signal || '');
  const accent = isBuy ? '#34D399' : '#F87171';
  return (
    <View style={styles.setupRow}>
      <View style={styles.setupTopRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.setupSymbol}>{pick.symbol}</Text>
          <Text style={styles.setupName} numberOfLines={1}>
            {pick.name || ''}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          <SignalPill label={pick.signal || 'WAIT'} />
          <Text style={styles.setupMeta}>
            {pick.confidence ? `${pick.confidence}%` : ''}
            {pick.riskReward ? ` · R:R 1:${pick.riskReward}` : ''}
          </Text>
        </View>
      </View>

      <View style={styles.setupGrid}>
        <Stat label="Entry" value={`₹${pick.entryLow}–${pick.entryHigh}`} />
        <Stat label="SL" value={`₹${pick.stopLoss}`} color="#F87171" />
        <Stat label="T1 / T2" value={`₹${pick.target1} / ₹${pick.target2}`} color="#34D399" />
        <Stat label="Qty" value={String(pick.qty || '—')} />
        <Stat label="CMP" value={`₹${pick.cmp}`} />
        <Stat
          label="Risk ₹"
          value={pick.potentialLoss ? `₹${Math.round(pick.potentialLoss)}` : '—'}
          color={accent}
        />
      </View>

      {pick.reasons && pick.reasons.length > 0 ? (
        <Text style={styles.reasonText} numberOfLines={3}>
          {pick.reasons.slice(0, 2).join(' · ')}
        </Text>
      ) : null}
      {pick.validity ? <Text style={styles.validityText}>{pick.validity}</Text> : null}
    </View>
  );
}

export default function MorningBriefModal({
  visible,
  onClose,
  disableBackHandler = false,
  layerIndex = 0,
  activationKey = 0,
}) {
  const insets = useSafeAreaInsets();
  const { userScope } = useAuth();
  const riskStorageKey = `@stock_risk_config_v1_${userScope || 'guest'}`;

  const [brief, setBrief] = useState(null);
  const [prevEval, setPrevEval] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reminder, setReminder] = useState({ supported: false, scheduled: false });
  const [reminderBusy, setReminderBusy] = useState(false);
  const [reminderNote, setReminderNote] = useState('');
  const [sharing, setSharing] = useState(false);
  const loadedKeyRef = useRef(-1);
  const rearmedRef = useRef(false);

  const readRiskConfig = useCallback(async () => {
    try {
      const raw = await AsyncStorage.getItem(riskStorageKey);
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed ? { ...DEFAULT_RISK_CONFIG, ...parsed } : DEFAULT_RISK_CONFIG;
    } catch (_e) {
      return DEFAULT_RISK_CONFIG;
    }
  }, [riskStorageKey]);

  const refreshReminder = useCallback(async () => {
    const info = await getReminderInfo();
    setReminder(info);
    return info;
  }, []);

  // The OS can drop a scheduled alarm (reboot, cleanup, app update). In that
  // case the flag is still on, so quietly re-arm it once per screen open.
  const rearmIfNeeded = useCallback(
    async (info) => {
      if (!info || !info.needsRearm || rearmedRef.current) return;
      rearmedRef.current = true;
      const res = await scheduleMorningReminder();
      if (res.ok) await refreshReminder();
    },
    [refreshReminder]
  );

  const generate = useCallback(
    async (force = false) => {
      setLoading(true);
      setError('');
      try {
        const riskConfig = await readRiskConfig();
        const overview = await fetchMarketOverview('NSE', { forceRefresh: force });
        if (!overview || overview.error || !Array.isArray(overview.stocks) || overview.stocks.length === 0) {
          setError(
            overview?.errorMessage ||
              'Live market data nahi mila. Internet check karo aur dobara koshish karo.'
          );
          setLoading(false);
          return;
        }

        const todayKey = istDateKey();
        const nextBrief = buildMorningBrief({
          stocks: overview.stocks,
          indices: overview.indices || [],
          breadth: overview.breadth || null,
          riskConfig,
          now: new Date(),
        });
        await saveBrief(nextBrief);
        setBrief(nextBrief);

        const previous = await loadPreviousBrief(todayKey);
        if (previous) {
          const result = evaluateBriefPicks(previous, overview.stocks);
          setPrevEval(result.summary ? result : null);
        } else {
          setPrevEval(null);
        }
      } catch (e) {
        setError(e?.message || 'Report banane me problem aayi.');
      } finally {
        setLoading(false);
      }
    },
    [readRiskConfig]
  );

  // Load today's saved report when the screen opens.
  useEffect(() => {
    if (!visible || activationKey === loadedKeyRef.current) return;
    loadedKeyRef.current = activationKey;
    rearmedRef.current = false;
    let alive = true;
    (async () => {
      const todayKey = istDateKey();
      const saved = await loadBrief(todayKey);
      if (!alive) return;
      setBrief(saved);
      setPrevEval(null);
      setError('');
      const info = await refreshReminder();
      if (alive) await rearmIfNeeded(info);
    })();
    return () => {
      alive = false;
    };
  }, [visible, activationKey, refreshReminder, rearmIfNeeded]);

  const sharePdf = async () => {
    if (!brief || sharing) return;
    setSharing(true);
    try {
      const html = briefToHtml(brief);
      if (Platform.OS === 'web') {
        webPrintHtml(html);
      } else {
        const { uri } = await Print.printToFileAsync({ html });
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(uri, {
            mimeType: 'application/pdf',
            dialogTitle: `Morning Brief ${brief.dateKey}`,
            UTI: 'com.adobe.pdf',
          });
        }
      }
    } catch (_e) {
      setError('PDF share nahi ho paya.');
    } finally {
      setSharing(false);
    }
  };

  const toggleReminder = async (nextValue) => {
    if (reminderBusy) return;
    const turnOn = typeof nextValue === 'boolean' ? nextValue : !reminder.scheduled;
    setReminderBusy(true);
    setReminderNote('');
    // Optimistic flip so the switch answers the tap at once.
    setReminder((prev) => ({ ...prev, scheduled: turnOn }));

    const res = turnOn ? await scheduleMorningReminder() : await cancelMorningReminder();
    if (!res.ok) {
      setReminder((prev) => ({ ...prev, scheduled: !turnOn }));
      if (res.reason === 'denied') {
        setReminderNote('Notification permission nahi mili. Phone settings me allow karo.');
      } else if (res.reason === 'unsupported') {
        setReminderNote('Ye reminder sirf phone app me chalta hai.');
      } else {
        setReminderNote(`Reminder set nahi hua: ${res.reason}`);
      }
    } else if (turnOn) {
      setReminderNote(
        res.mode === 'once'
          ? 'Reminder on. Phone ne repeat block kiya, isliye kal 8:45 ke liye ek alarm set hua hai.'
          : 'Reminder on. Roz 8:45 par notification aayegi.'
      );
    } else {
      setReminderNote('Reminder off ho gaya.');
    }

    await refreshReminder();
    setReminderBusy(false);
  };

  const tone = TONE[brief?.marketBias?.tone] || TONE.flat;

  const reminderCard = (
    <Card>
      <View style={styles.reminderRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.reminderTitle}>
            Roz {REMINDER_HOUR}:{String(REMINDER_MINUTE).padStart(2, '0')} IST reminder
          </Text>
          <Text style={styles.reminderSub}>
            {!reminder.supported
              ? 'Sirf phone app me chalta hai (browser me nahi).'
              : reminder.scheduled
              ? reminder.nextTrigger
                ? `On hai · agli notification: ${formatNextTrigger(reminder.nextTrigger)}`
                : 'On hai · roz subah notification aayegi.'
              : 'Off hai · subah yaad dilane ke liye on karo.'}
          </Text>
        </View>
        <Switch
          value={!!reminder.scheduled}
          onValueChange={toggleReminder}
          disabled={!reminder.supported || reminderBusy}
          trackColor={{ false: '#334155', true: 'rgba(52, 211, 153, 0.55)' }}
          thumbColor={reminder.scheduled ? '#34D399' : '#94A3B8'}
          ios_backgroundColor="#334155"
          accessibilityLabel="Morning brief reminder"
        />
      </View>

      {reminder.supported && reminder.permission && !reminder.permission.granted ? (
        <TouchableOpacity
          onPress={openNotificationSettings}
          style={styles.settingsRow}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Open notification settings"
        >
          <Ionicons name="settings-outline" size={14} color="#FCD34D" />
          <Text style={styles.settingsText}>Settings kholo</Text>
        </TouchableOpacity>
      ) : null}

      {reminder.supported && reminder.permission && !reminder.permission.granted ? (
        <Text style={[styles.reminderNote, { color: '#FCA5A5' }]}>
          Notification permission: {reminder.permission.status}. Iske bina reminder nahi aayega.
          Settings kholo, notifications allow karo, phir switch on karo.
        </Text>
      ) : null}

      {reminderNote ? <Text style={styles.reminderNote}>{reminderNote}</Text> : null}
    </Card>
  );

  return (
    <DrawerSlideModal
      visible={visible}
      onClose={onClose}
      disableBackHandler={disableBackHandler}
      layerIndex={layerIndex}
      activationKey={activationKey}
    >
      <View style={styles.root}>
        <LinearGradient
          colors={['#0B1220', '#0D1D1E', '#081414']}
          locations={[0, 0.5, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />

        {/* Header */}
        <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
          <TouchableOpacity
            onPress={onClose}
            style={styles.headerBtn}
            hitSlop={HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel="Close morning brief"
          >
            <Ionicons name="arrow-back" size={20} color="#CBD5E1" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Morning Brief</Text>
            <Text style={styles.headerSub}>9:15 se pehle ka plan</Text>
          </View>
          <TouchableOpacity
            onPress={() => generate(true)}
            style={styles.headerBtn}
            hitSlop={HIT_SLOP}
            disabled={loading}
            accessibilityRole="button"
            accessibilityLabel="Refresh report"
          >
            <Ionicons name="refresh" size={19} color={loading ? '#475569' : '#6EE7B7'} />
          </TouchableOpacity>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 28 }]}
          showsVerticalScrollIndicator={false}
        >
          {!brief && !loading ? (
            <Card>
              <View style={styles.emptyIcon}>
                <MaterialCommunityIcons name="weather-sunset-up" size={26} color="#34D399" />
              </View>
              <Text style={styles.emptyTitle}>Aaj ki report banao</Text>
              <Text style={styles.emptyText}>
                App aaj ke stocks scan karega, phir buy / sell setups, stop loss, targets aur
                aaj ke rules dikhayega. Isme 30–60 second lag sakte hain.
              </Text>
              <TouchableOpacity onPress={() => generate(true)} activeOpacity={0.85}>
                <LinearGradient
                  colors={['#34D399', '#0D9488']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.primaryBtn}
                >
                  <MaterialCommunityIcons name="radar" size={18} color="#04120E" />
                  <Text style={styles.primaryBtnText}>Report banao</Text>
                </LinearGradient>
              </TouchableOpacity>
            </Card>
          ) : null}

          {loading ? (
            <Card style={{ alignItems: 'center', paddingVertical: 26 }}>
              <ActivityIndicator size="large" color="#34D399" />
              <Text style={styles.loadingTitle}>Market scan chal raha hai…</Text>
              <Text style={styles.loadingText}>
                NSE stocks ka 1 saal ka data aa raha hai. Screen band mat karo.
              </Text>
            </Card>
          ) : null}

          {error ? (
            <Card style={{ borderColor: 'rgba(239, 68, 68, 0.4)' }}>
              <Text style={styles.errorText}>{error}</Text>
            </Card>
          ) : null}

          {/* Always visible, even before a report is generated */}
          {reminderCard}

          {brief && !loading ? (
            <>
              {/* Market bias */}
              <Card style={{ borderColor: tone.border }}>
                <View style={styles.biasRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardTag}>MARKET BIAS</Text>
                    <Text style={[styles.biasLabel, { color: tone.color }]}>
                      {brief.marketBias?.label || 'Mixed'}
                    </Text>
                    <Text style={styles.biasMeta}>
                      {brief.dateKey} · bana {brief.generatedClock} · {brief.scannedCount} stocks scan
                    </Text>
                  </View>
                  <View style={[styles.biasBadge, { backgroundColor: tone.bg, borderColor: tone.border }]}>
                    <MaterialCommunityIcons
                      name={brief.marketBias?.tone === 'down' ? 'trending-down' : 'trending-up'}
                      size={24}
                      color={tone.color}
                    />
                  </View>
                </View>
                <View style={styles.divider} />
                {(brief.marketBias?.reasons || []).map((r, i) => (
                  <View key={`reason-${i}`} style={styles.bulletRow}>
                    <Text style={styles.bulletDot}>•</Text>
                    <Text style={styles.bulletText}>{r}</Text>
                  </View>
                ))}
              </Card>

              {/* Buy setups */}
              <Text style={styles.sectionTitle}>Buy setups ({brief.buys?.length || 0})</Text>
              {brief.buys && brief.buys.length > 0 ? (
                brief.buys.map((p) => (
                  <Card key={`buy-${p.symbol}`} style={{ padding: 0 }}>
                    <SetupRow pick={p} />
                  </Card>
                ))
              ) : (
                <Card>
                  <Text style={styles.emptyText}>
                    Aaj koi clear buy setup nahi mila. Ye bhi ek achha signal hai — wait karo.
                  </Text>
                </Card>
              )}

              {/* Sell setups */}
              <Text style={styles.sectionTitle}>Sell / short setups ({brief.sells?.length || 0})</Text>
              {brief.sells && brief.sells.length > 0 ? (
                brief.sells.map((p) => (
                  <Card key={`sell-${p.symbol}`} style={{ padding: 0 }}>
                    <SetupRow pick={p} />
                  </Card>
                ))
              ) : (
                <Card>
                  <Text style={styles.emptyText}>Aaj koi sell setup nahi mila.</Text>
                </Card>
              )}

              {/* Intraday picks */}
              {brief.intradayPicks && brief.intradayPicks.length > 0 ? (
                <>
                  <Text style={styles.sectionTitle}>Intraday watch</Text>
                  <Card>
                    {brief.intradayPicks.map((p, i) => (
                      <View
                        key={`intra-${p.symbol}`}
                        style={[styles.intraRow, i > 0 && styles.intraRowBorder]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={styles.setupSymbol}>{p.symbol}</Text>
                          <Text style={styles.setupMeta}>
                            CMP ₹{p.cmp} · target ₹{p.targetPrice} · SL ₹{p.stopLoss}
                          </Text>
                        </View>
                        <SignalPill label={p.verdict || 'WAIT'} />
                      </View>
                    ))}
                  </Card>
                </>
              ) : null}

              {/* Avoid */}
              {brief.avoid && brief.avoid.length > 0 ? (
                <>
                  <Text style={styles.sectionTitle}>Aaj door raho</Text>
                  <Card>
                    {brief.avoid.map((a, i) => (
                      <View key={`avoid-${a.symbol}`} style={[styles.intraRow, i > 0 && styles.intraRowBorder]}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.setupSymbol}>{a.symbol}</Text>
                          <Text style={styles.setupMeta}>{a.reason}</Text>
                        </View>
                      </View>
                    ))}
                  </Card>
                </>
              ) : null}

              {/* Rules */}
              <Text style={styles.sectionTitle}>Aaj ke rules</Text>
              <Card>
                {(brief.rules || []).map((r, i) => (
                  <View key={`rule-${i}`} style={styles.bulletRow}>
                    <Text style={styles.bulletDot}>{i + 1}.</Text>
                    <Text style={styles.bulletText}>{r}</Text>
                  </View>
                ))}
              </Card>

              {/* Yesterday's result */}
              {prevEval ? (
                <Card style={{ borderColor: 'rgba(56, 189, 248, 0.3)' }}>
                  <Text style={styles.cardTag}>PICHHLI REPORT KA RESULT · {prevEval.dateKey}</Text>
                  <View style={styles.evalRow}>
                    <Stat label="Target hit" value={String(prevEval.target)} color="#34D399" />
                    <Stat label="SL hit" value={String(prevEval.stop)} color="#F87171" />
                    <Stat
                      label="Hit rate"
                      value={prevEval.hitRate == null ? '—' : `${prevEval.hitRate}%`}
                      color="#7DD3FC"
                    />
                  </View>
                  <Text style={styles.evalNote}>
                    {prevEval.total} picks me se {prevEval.target} target, {prevEval.stop} stop loss,{' '}
                    {prevEval.open} abhi khule.
                  </Text>
                </Card>
              ) : null}

              <TouchableOpacity onPress={sharePdf} disabled={sharing} activeOpacity={0.85}>
                <View style={styles.secondaryBtn}>
                  <Ionicons name="share-outline" size={18} color="#6EE7B7" />
                  <Text style={styles.secondaryBtnText}>
                    {sharing ? 'Bana rahe hain…' : 'PDF / Print share karo'}
                  </Text>
                </View>
              </TouchableOpacity>

              <Text style={styles.disclaimer}>{brief.disclaimer}</Text>
            </>
          ) : null}
        </ScrollView>
      </View>
    </DrawerSlideModal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.bgDark },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(52, 211, 153, 0.16)',
    backgroundColor: '#0B1220',
  },
  headerBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(30, 41, 59, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
  },
  headerTitle: { fontSize: 17, fontWeight: '800', color: '#FFFFFF' },
  headerSub: { fontSize: 11, color: '#94A3B8', marginTop: 1 },
  content: { padding: 14, gap: 10 },
  card: {
    backgroundColor: 'rgba(30, 41, 59, 0.55)',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.22)',
    padding: 13,
  },
  cardTag: { fontSize: 10, fontWeight: '800', color: '#64748B', letterSpacing: 0.6 },
  divider: { height: 1, backgroundColor: 'rgba(148, 163, 184, 0.14)', marginVertical: 9 },
  biasRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  biasLabel: { fontSize: 22, fontWeight: '900', marginTop: 2 },
  biasMeta: { fontSize: 11, color: '#94A3B8', marginTop: 3 },
  biasBadge: {
    width: 46,
    height: 46,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bulletRow: { flexDirection: 'row', gap: 7, marginBottom: 4 },
  bulletDot: { fontSize: 12, color: '#64748B', fontWeight: '800', minWidth: 12 },
  bulletText: { flex: 1, fontSize: 12, color: '#CBD5E1', lineHeight: 17 },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#6EE7B7',
    letterSpacing: 0.5,
    marginTop: 8,
    textTransform: 'uppercase',
  },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 7, borderWidth: 1 },
  pillText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.3 },
  setupRow: { padding: 12 },
  setupTopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  setupSymbol: { fontSize: 14.5, fontWeight: '800', color: '#F8FAFC' },
  setupName: { fontSize: 11, color: '#94A3B8', marginTop: 1 },
  setupMeta: { fontSize: 10.5, color: '#94A3B8' },
  setupGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 9,
    gap: 6,
  },
  statBox: {
    minWidth: '30%',
    flexGrow: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    borderRadius: 9,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  statLabel: { fontSize: 9.5, color: '#64748B', fontWeight: '700' },
  statValue: { fontSize: 12, color: '#E2E8F0', fontWeight: '800', marginTop: 2 },
  reasonText: { fontSize: 11, color: '#94A3B8', marginTop: 8, lineHeight: 16 },
  validityText: { fontSize: 10.5, color: '#64748B', marginTop: 5, fontStyle: 'italic' },
  intraRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9 },
  intraRowBorder: { borderTopWidth: 1, borderTopColor: 'rgba(148, 163, 184, 0.12)' },
  emptyIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(52, 211, 153, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.3)',
    marginBottom: 10,
  },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: '#F8FAFC' },
  emptyText: { fontSize: 12, color: '#94A3B8', lineHeight: 17, marginTop: 6 },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 14,
    paddingVertical: 13,
    borderRadius: 12,
  },
  primaryBtnText: { fontSize: 14, fontWeight: '900', color: '#04120E' },
  loadingTitle: { fontSize: 14, fontWeight: '800', color: '#F8FAFC', marginTop: 12 },
  loadingText: { fontSize: 11.5, color: '#94A3B8', marginTop: 6, textAlign: 'center' },
  errorText: { fontSize: 12, color: '#FCA5A5', lineHeight: 17 },
  evalRow: { flexDirection: 'row', gap: 6, marginTop: 9 },
  evalNote: { fontSize: 11, color: '#94A3B8', marginTop: 8 },
  reminderRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  reminderTitle: { fontSize: 13.5, fontWeight: '800', color: '#F8FAFC' },
  reminderSub: { fontSize: 11, color: '#94A3B8', marginTop: 3, lineHeight: 15 },
  settingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    marginTop: 10,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: 'rgba(252, 211, 77, 0.35)',
    backgroundColor: 'rgba(245, 158, 11, 0.1)',
  },
  settingsText: { fontSize: 11.5, fontWeight: '700', color: '#FCD34D' },
  reminderNote: { fontSize: 11, color: '#94A3B8', lineHeight: 16, marginTop: 9 },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.35)',
    backgroundColor: 'rgba(52, 211, 153, 0.08)',
    marginTop: 4,
  },
  secondaryBtnText: { fontSize: 13, fontWeight: '800', color: '#6EE7B7' },
  disclaimer: { fontSize: 10, color: '#64748B', lineHeight: 15, marginTop: 8 },
});
