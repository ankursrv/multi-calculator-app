import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AppState,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  Vibration,
  View,
} from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Haptics from 'expo-haptics';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from './AuthContext';
import { fetchFastLiveQuote, LIVE_TICK_INTERVAL_MS } from '../lib/stockMarketApi';
import {
  ALERT_VIBRATION_OPTIONS,
  DEFAULT_ALERT_PREFS,
  buildPriceAlertRecord,
  evaluateAlertHit,
  loadAlertPrefs,
  loadPriceAlerts,
  saveAlertPrefs,
  savePriceAlerts,
} from '../lib/priceAlertsStorage';
import PriceAlertsModal from '../components/PriceAlertsModal';

const SOUND_ASSETS = {
  bell_chime: require('../../assets/sounds/bell_chime.wav'),
  radar_alert: require('../../assets/sounds/radar_alert.wav'),
  urgent_ring: require('../../assets/sounds/urgent_ring.wav'),
};

// Matches expo-notifications NotificationChannelManager.types AndroidImportance enum
const ANDROID_IMPORTANCE_DEFAULT = 5;
const ANDROID_IMPORTANCE_HIGH = 6;
const ANDROID_IMPORTANCE_MAX = 7;

if (Platform.OS !== 'web') {
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
        shouldShowBanner: true,
        shouldShowList: true,
      }),
    });
  } catch (_e) {
    // ignore if unavailable in environment
  }
}

const PriceAlertContext = createContext({
  alerts: [],
  activeAlertCount: 0,
  prefs: DEFAULT_ALERT_PREFS,
  openAlertsModal: () => {},
  checkPriceAgainstAlerts: () => {},
});

function getVibrationPattern(id) {
  return (
    ALERT_VIBRATION_OPTIONS.find((v) => v.id === id)?.pattern ||
    ALERT_VIBRATION_OPTIONS[0].pattern
  );
}

function playWebFallbackTone(soundOption) {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const notes =
      soundOption === 'urgent_ring'
        ? [1174, 1568, 1174, 1568]
        : soundOption === 'radar_alert'
        ? [1046, 1046, 1396]
        : [880, 1318];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + idx * 0.14;
      gain.gain.setValueAtTime(0.18, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.13);
    });
  } catch (_e) {
    // ignore web audio errors
  }
}

export function PriceAlertProvider({ children }) {
  const insets = useSafeAreaInsets();
  const { userScope } = useAuth();

  const [alerts, setAlerts] = useState([]);
  const [prefs, setPrefs] = useState(DEFAULT_ALERT_PREFS);
  const [modalOpen, setModalOpen] = useState(false);
  const [initialStock, setInitialStock] = useState(null);
  const [bannerAlert, setBannerAlert] = useState(null);

  const alertsRef = useRef([]);
  const channelsReadyRef = useRef(false);
  const lastRepeatHitRef = useRef({});
  const appStateRef = useRef(AppState.currentState);

  useEffect(() => {
    alertsRef.current = alerts;
  }, [alerts]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      appStateRef.current = next;
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    let alive = true;
    Promise.all([loadPriceAlerts(userScope), loadAlertPrefs(userScope)]).then(
      ([loadedAlerts, loadedPrefs]) => {
        if (!alive) return;
        setAlerts(loadedAlerts);
        setPrefs(loadedPrefs);
      }
    );
    return () => {
      alive = false;
    };
  }, [userScope]);

  const ensureNotificationSetup = useCallback(async (askPermission = false) => {
    if (Platform.OS === 'web') return;
    try {
      if (!channelsReadyRef.current && Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('alerts_default_vibrate', {
          name: 'Price Alerts (Ring + Vibrate)',
          importance: ANDROID_IMPORTANCE_MAX,
          sound: 'default',
          vibrationPattern: [0, 300, 160, 300],
          enableVibrate: true,
        });
        await Notifications.setNotificationChannelAsync('alerts_default_ring', {
          name: 'Price Alerts (Ring Only)',
          importance: ANDROID_IMPORTANCE_HIGH,
          sound: 'default',
          enableVibrate: false,
        });
        await Notifications.setNotificationChannelAsync('alerts_vibrate_only', {
          name: 'Price Alerts (Vibrate Only)',
          importance: ANDROID_IMPORTANCE_HIGH,
          sound: null,
          vibrationPattern: [0, 350, 160, 350],
          enableVibrate: true,
        });
        await Notifications.setNotificationChannelAsync('alerts_silent', {
          name: 'Price Alerts (Silent)',
          importance: ANDROID_IMPORTANCE_DEFAULT,
          sound: null,
          enableVibrate: false,
        });
        channelsReadyRef.current = true;
      }

      if (askPermission) {
        const perm = await Notifications.getPermissionsAsync();
        if (perm.status !== 'granted') {
          await Notifications.requestPermissionsAsync();
        }
      }
    } catch (_e) {
      // ignore setup failures in unsupported environments
    }
  }, []);

  const triggerSoundAndVibration = useCallback(
    async ({ deliveryMode, soundOption, vibrationPattern, title, body }) => {
      const wantsRing = deliveryMode === 'ring_vibrate' || deliveryMode === 'ring';
      const wantsVibrate =
        deliveryMode === 'ring_vibrate' || deliveryMode === 'vibrate';

      if (wantsVibrate) {
        try {
          const pattern = getVibrationPattern(vibrationPattern);
          Vibration.vibrate(pattern);
          if (Platform.OS !== 'web') {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
              () => {}
            );
          }
        } catch (_e) {
          // ignore vibration error
        }
      }

      if (wantsRing) {
        if (soundOption !== 'default' && SOUND_ASSETS[soundOption]) {
          try {
            if (Platform.OS !== 'web') {
              await setAudioModeAsync({ playsInSilentMode: true });
            }
            const player = createAudioPlayer(SOUND_ASSETS[soundOption]);
            player.play();
            setTimeout(() => {
              try {
                player.release();
              } catch (_e) {
                // ignore cleanup
              }
            }, 3000);
          } catch (_e) {
            playWebFallbackTone(soundOption);
          }
        } else if (Platform.OS === 'web') {
          playWebFallbackTone(soundOption);
        }
      }

      if (Platform.OS !== 'web') {
        try {
          await ensureNotificationSetup(false);
          const useOsDefaultRing = wantsRing && soundOption === 'default';
          const channelId =
            deliveryMode === 'silent'
              ? 'alerts_silent'
              : deliveryMode === 'vibrate'
              ? 'alerts_vibrate_only'
              : useOsDefaultRing && wantsVibrate
              ? 'alerts_default_vibrate'
              : useOsDefaultRing
              ? 'alerts_default_ring'
              : wantsVibrate
              ? 'alerts_vibrate_only'
              : 'alerts_silent';

          await Notifications.scheduleNotificationAsync({
            content: {
              title: title || 'Stock Price Alert',
              body: body || 'Target price reached.',
              sound: useOsDefaultRing ? 'default' : false,
              android: { channelId },
            },
            trigger: null,
          });
        } catch (_e) {
          // ignore notification error in simulator/web
        }
      }
    },
    [ensureNotificationSetup]
  );

  const fireTriggeredAlerts = useCallback(
    async (hitPairs = []) => {
      if (!hitPairs.length) return;
      const now = Date.now();
      const updatedIds = new Map();

      for (const { alert, livePrice } of hitPairs) {
        if (alert.repeat) {
          const prevHit = lastRepeatHitRef.current[alert.id] || 0;
          if (now - prevHit < 60000) continue; // avoid repeating more than once per minute
          lastRepeatHitRef.current[alert.id] = now;
        }
        updatedIds.set(alert.id, { livePrice, now, repeat: alert.repeat });

        const title = `Price Alert: ${alert.symbol} (${alert.exchange})`;
        const condWord = alert.condition === 'BELOW' ? 'dropped to' : 'reached';
        const body = `${alert.symbol} ${condWord} ₹${Number(livePrice).toFixed(2)} (Target ${
          alert.condition === 'BELOW' ? '≤' : '≥'
        } ₹${Number(alert.targetPrice).toFixed(2)})`;

        setBannerAlert({
          id: `${alert.id}_${now}`,
          title,
          body,
        });

        triggerSoundAndVibration({
          deliveryMode: alert.deliveryMode,
          soundOption: alert.soundOption,
          vibrationPattern: alert.vibrationPattern,
          title,
          body,
        });
      }

      if (updatedIds.size > 0) {
        const nextList = alertsRef.current.map((a) => {
          const hit = updatedIds.get(a.id);
          if (!hit) return a;
          return {
            ...a,
            status: hit.repeat ? 'active' : 'triggered',
            triggeredAt: hit.now,
            triggeredPrice: hit.livePrice,
          };
        });
        alertsRef.current = nextList;
        setAlerts(nextList);
        await savePriceAlerts(userScope, nextList);
      }
    },
    [triggerSoundAndVibration, userScope]
  );

  useEffect(() => {
    if (!bannerAlert) return undefined;
    const t = setTimeout(() => setBannerAlert(null), 6500);
    return () => clearTimeout(t);
  }, [bannerAlert]);

  const checkPriceAgainstAlerts = useCallback(
    (symbol, exchange = 'NSE', livePrice) => {
      const cleanSym = String(symbol || '').trim().toUpperCase();
      const exch = exchange === 'BSE' ? 'BSE' : 'NSE';
      const px = Number(livePrice);
      if (!cleanSym || !Number.isFinite(px) || px <= 0) return;

      const hits = [];
      for (const alt of alertsRef.current) {
        if (alt.symbol === cleanSym && alt.exchange === exch && evaluateAlertHit(alt, px)) {
          hits.push({ alert: alt, livePrice: px });
        }
      }
      if (hits.length > 0) {
        fireTriggeredAlerts(hits);
      }
    },
    [fireTriggeredAlerts]
  );

  // Poll active price alerts every 800ms (non-overlapping) while app is in foreground
  useEffect(() => {
    const active = alerts.filter((a) => a.status === 'active');
    if (active.length === 0) return undefined;

    let alive = true;
    let timerId = null;

    const poll = async () => {
      if (!alive) return;
      if (appStateRef.current === 'active') {
        const currentActive = alertsRef.current.filter((a) => a.status === 'active');
        if (currentActive.length > 0) {
          const uniquePairs = new Map();
          for (const alt of currentActive) {
            const key = `${alt.symbol}_${alt.exchange}`;
            if (!uniquePairs.has(key)) {
              uniquePairs.set(key, {
                symbol: alt.symbol,
                exchange: alt.exchange,
                mcId: alt.mcId,
              });
            }
          }

          const hits = [];
          await Promise.all(
            Array.from(uniquePairs.values()).map(async ({ symbol, exchange, mcId }) => {
              try {
                const q = await fetchFastLiveQuote(symbol, exchange, {
                  mcId: mcId || '',
                });
                if (!alive || !q || q.error || !(q.price > 0)) return;
                for (const alt of alertsRef.current) {
                  if (
                    alt.symbol === symbol &&
                    alt.exchange === exchange &&
                    evaluateAlertHit(alt, q.price)
                  ) {
                    hits.push({ alert: alt, livePrice: q.price });
                  }
                }
              } catch (_e) {
                // ignore network errors during background poll
              }
            })
          );

          if (alive && hits.length > 0) {
            fireTriggeredAlerts(hits);
          }
        }
      }

      if (alive) {
        timerId = setTimeout(poll, LIVE_TICK_INTERVAL_MS);
      }
    };

    poll();
    return () => {
      alive = false;
      if (timerId) clearTimeout(timerId);
    };
  }, [alerts, fireTriggeredAlerts]);

  const openAlertsModal = useCallback(
    (prefill = null) => {
      ensureNotificationSetup(false);
      setInitialStock({
        nonce: Date.now(),
        symbol: prefill?.symbol || '',
        stockName: prefill?.stockName || '',
        exchange: prefill?.exchange === 'BSE' ? 'BSE' : 'NSE',
        mcId: prefill?.mcId || '',
        marketPrice: Number(prefill?.marketPrice) || 0,
      });
      setModalOpen(true);
    },
    [ensureNotificationSetup]
  );

  const handleCreateAlert = useCallback(
    async (draft) => {
      if (draft.deliveryMode !== 'silent') {
        await ensureNotificationSetup(true);
      }
      const nextPrefs = {
        deliveryMode: draft.deliveryMode,
        soundOption: draft.soundOption,
        vibrationPattern: draft.vibrationPattern,
      };
      setPrefs(nextPrefs);
      await saveAlertPrefs(userScope, nextPrefs);

      const record = buildPriceAlertRecord(draft);
      const nextList = [record, ...alertsRef.current];
      alertsRef.current = nextList;
      setAlerts(nextList);
      await savePriceAlerts(userScope, nextList);

      if (draft.createdPrice > 0 && evaluateAlertHit(record, draft.createdPrice)) {
        fireTriggeredAlerts([{ alert: record, livePrice: draft.createdPrice }]);
      }
    },
    [ensureNotificationSetup, userScope, fireTriggeredAlerts]
  );

  const handleDeleteAlert = useCallback(
    async (alertId) => {
      const next = alertsRef.current.filter((a) => a.id !== alertId);
      alertsRef.current = next;
      setAlerts(next);
      await savePriceAlerts(userScope, next);
    },
    [userScope]
  );

  const handleReactivateAlert = useCallback(
    async (alertId) => {
      const next = alertsRef.current.map((a) =>
        a.id === alertId
          ? { ...a, status: 'active', triggeredAt: null, triggeredPrice: null }
          : a
      );
      alertsRef.current = next;
      setAlerts(next);
      await savePriceAlerts(userScope, next);
    },
    [userScope]
  );

  const handleTestFeedback = useCallback(
    async ({ deliveryMode, soundOption, vibrationPattern }) => {
      if (deliveryMode !== 'silent') {
        await ensureNotificationSetup(true);
      }
      await triggerSoundAndVibration({
        deliveryMode,
        soundOption,
        vibrationPattern,
        title: 'Test Price Alert',
        body: 'Sample stock price alert notification preview.',
      });
    },
    [ensureNotificationSetup, triggerSoundAndVibration]
  );

  const activeAlertCount = useMemo(
    () => alerts.filter((a) => a.status === 'active').length,
    [alerts]
  );

  const value = useMemo(
    () => ({
      alerts,
      activeAlertCount,
      prefs,
      openAlertsModal,
      checkPriceAgainstAlerts,
    }),
    [alerts, activeAlertCount, prefs, openAlertsModal, checkPriceAgainstAlerts]
  );

  return (
    <PriceAlertContext.Provider value={value}>
      {children}

      {bannerAlert ? (
        <View
          pointerEvents="box-none"
          style={[styles.bannerWrap, { top: Math.max(insets.top + 8, 16) }]}
        >
          <View style={styles.bannerCard}>
            <View style={styles.bannerIcon}>
              <Ionicons name="notifications" size={18} color="#052E16" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.bannerTitle} numberOfLines={1}>
                {bannerAlert.title}
              </Text>
              <Text style={styles.bannerBody} numberOfLines={2}>
                {bannerAlert.body}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => setBannerAlert(null)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="close" size={18} color="#94A3B8" />
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      <PriceAlertsModal
        visible={modalOpen}
        initialStock={initialStock}
        alerts={alerts}
        prefs={prefs}
        onClose={() => setModalOpen(false)}
        onCreateAlert={handleCreateAlert}
        onDeleteAlert={handleDeleteAlert}
        onReactivateAlert={handleReactivateAlert}
        onTestFeedback={handleTestFeedback}
      />
    </PriceAlertContext.Provider>
  );
}

export function usePriceAlerts() {
  return useContext(PriceAlertContext);
}

const styles = StyleSheet.create({
  bannerWrap: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 9999,
  },
  bannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#0B1220',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#34D399',
    paddingHorizontal: 12,
    paddingVertical: 10,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 12,
    elevation: 16,
  },
  bannerIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#34D399',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  bannerBody: {
    fontSize: 11.5,
    color: '#A7F3D0',
    marginTop: 1,
  },
});
