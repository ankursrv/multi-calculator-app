import AsyncStorage from '@react-native-async-storage/async-storage';

const ALERTS_KEY_PREFIX = '@stock_price_alerts_v1_';
const ALERT_PREFS_KEY_PREFIX = '@stock_price_alert_prefs_v1_';

export const ALERT_DELIVERY_MODES = [
  { id: 'ring_vibrate', label: 'Ring + Vibrate' },
  { id: 'ring', label: 'Ring Only' },
  { id: 'vibrate', label: 'Vibrate Only' },
  { id: 'silent', label: 'Silent Banner' },
];

export const ALERT_SOUND_OPTIONS = [
  { id: 'default', label: 'Mobile Default' },
  { id: 'bell_chime', label: 'Bell Chime' },
  { id: 'radar_alert', label: 'Radar Alert' },
  { id: 'urgent_ring', label: 'Urgent Ring' },
];

export const ALERT_VIBRATION_OPTIONS = [
  { id: 'default', label: 'Default', pattern: [0, 300, 160, 300] },
  { id: 'short', label: 'Short Pulse', pattern: [0, 180] },
  { id: 'double', label: 'Double Buzz', pattern: [0, 260, 140, 260] },
  { id: 'ring', label: 'Long Ring', pattern: [0, 500, 180, 500, 180, 500] },
];

export const DEFAULT_ALERT_PREFS = {
  deliveryMode: 'ring_vibrate',
  soundOption: 'default',
  vibrationPattern: 'default',
};

function round2(val) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

export async function loadPriceAlerts(userScope = 'guest') {
  try {
    const raw = await AsyncStorage.getItem(`${ALERTS_KEY_PREFIX}${userScope}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_e) {
    return [];
  }
}

export async function savePriceAlerts(userScope = 'guest', alerts = []) {
  try {
    await AsyncStorage.setItem(
      `${ALERTS_KEY_PREFIX}${userScope}`,
      JSON.stringify(alerts)
    );
  } catch (_e) {
    // ignore storage errors
  }
}

export async function loadAlertPrefs(userScope = 'guest') {
  try {
    const raw = await AsyncStorage.getItem(`${ALERT_PREFS_KEY_PREFIX}${userScope}`);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_ALERT_PREFS };
    return {
      deliveryMode: parsed.deliveryMode || DEFAULT_ALERT_PREFS.deliveryMode,
      soundOption: parsed.soundOption || DEFAULT_ALERT_PREFS.soundOption,
      vibrationPattern: parsed.vibrationPattern || DEFAULT_ALERT_PREFS.vibrationPattern,
    };
  } catch (_e) {
    return { ...DEFAULT_ALERT_PREFS };
  }
}

export async function saveAlertPrefs(userScope = 'guest', prefs = DEFAULT_ALERT_PREFS) {
  try {
    await AsyncStorage.setItem(
      `${ALERT_PREFS_KEY_PREFIX}${userScope}`,
      JSON.stringify({
        deliveryMode: prefs.deliveryMode || DEFAULT_ALERT_PREFS.deliveryMode,
        soundOption: prefs.soundOption || DEFAULT_ALERT_PREFS.soundOption,
        vibrationPattern: prefs.vibrationPattern || DEFAULT_ALERT_PREFS.vibrationPattern,
      })
    );
  } catch (_e) {
    // ignore storage errors
  }
}

export function buildPriceAlertRecord({
  symbol = '',
  stockName = '',
  exchange = 'NSE',
  mcId = '',
  condition = 'ABOVE',
  targetPrice = 0,
  createdPrice = 0,
  deliveryMode = DEFAULT_ALERT_PREFS.deliveryMode,
  soundOption = DEFAULT_ALERT_PREFS.soundOption,
  vibrationPattern = DEFAULT_ALERT_PREFS.vibrationPattern,
  repeat = false,
}) {
  const cleanSym = String(symbol || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9&-]/g, '');
  const now = Date.now();
  return {
    id: `ALT_${cleanSym || 'STK'}_${now}_${Math.floor(Math.random() * 1000)}`,
    symbol: cleanSym,
    stockName: String(stockName || cleanSym).trim(),
    exchange: exchange === 'BSE' ? 'BSE' : 'NSE',
    mcId: String(mcId || '').trim(),
    condition: condition === 'BELOW' ? 'BELOW' : 'ABOVE',
    targetPrice: round2(targetPrice),
    createdPrice: round2(createdPrice),
    deliveryMode,
    soundOption,
    vibrationPattern,
    repeat: Boolean(repeat),
    status: 'active', // 'active' | 'triggered'
    createdAt: now,
    triggeredAt: null,
    triggeredPrice: null,
  };
}

export function evaluateAlertHit(alert, livePrice) {
  const px = Number(livePrice);
  const target = Number(alert?.targetPrice);
  if (!alert || alert.status !== 'active') return false;
  if (!Number.isFinite(px) || px <= 0 || !Number.isFinite(target) || target <= 0) {
    return false;
  }
  if (alert.condition === 'BELOW') {
    return px <= target;
  }
  return px >= target;
}
