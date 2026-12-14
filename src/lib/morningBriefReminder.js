// Daily 08:45 IST reminder for the Morning Brief.
//
// This only schedules a local notification. The phone does not build the report
// in the background — the notification is a nudge, and the report is built when
// the user opens the Morning Brief screen. That keeps it reliable on both
// Android and iOS without a server.
//
// IMPORTANT: the switch state comes from our own stored flag, never from
// `getAllScheduledNotificationsAsync()`. On some Android builds that list comes
// back empty (or rejects) even when the alarm is armed, and trusting it made the
// switch jump back to Off right after the user turned it on.
import { Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';

export const REMINDER_HOUR = 8;
export const REMINDER_MINUTE = 45;
const ID_KEY = '@morning_brief_reminder_id';
const ON_KEY = '@morning_brief_reminder_on';
const MODE_KEY = '@morning_brief_reminder_mode';
const AT_KEY = '@morning_brief_reminder_at';
const NOTIF_DATA = { screen: 'morning-brief' };

// NOTE: we deliberately do NOT create a custom Android notification channel.
// On the user's phone `setNotificationChannelAsync` crashed with a native
// NullPointerException (see the 2026-12-14 report) and that blocked every
// notification and the whole toggle. Without a channel id Android uses the
// default channel Expo creates, which needs no native call from us.

function supported() {
  return Platform.OS === 'android' || Platform.OS === 'ios';
}

// Next 08:45 in IST as a real Date (used when the repeating daily trigger is
// refused by the OS, so Android still gets one alarm for the next morning).
export function nextReminderDate(now = new Date()) {
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
  const istMs = utcMs + 5.5 * 3600000;
  const target = new Date(istMs);
  target.setHours(REMINDER_HOUR, REMINDER_MINUTE, 0, 0);
  let diff = target.getTime() - istMs;
  if (diff <= 0) diff += 24 * 3600000;
  return new Date(now.getTime() + diff);
}

export async function getPermissionSummary() {
  if (!supported()) return { status: 'unsupported', granted: false, canAskAgain: false };
  try {
    const p = await Notifications.getPermissionsAsync();
    return {
      status: p.status || 'unknown',
      granted: !!p.granted,
      canAskAgain: p.canAskAgain !== false,
    };
  } catch (e) {
    return { status: 'error', granted: false, canAskAgain: true, error: e?.message || '' };
  }
}

async function ensurePermission() {
  const before = await getPermissionSummary();
  if (before.granted) return { ok: true };
  if (before.status === 'unsupported') return { ok: false, reason: 'unsupported' };
  try {
    const asked = await Notifications.requestPermissionsAsync();
    if (asked.granted) return { ok: true };
    return { ok: false, reason: 'denied' };
  } catch (e) {
    return { ok: false, reason: e?.message || 'permission-error' };
  }
}

// Best-effort lookup. Used only to enrich the UI and to avoid a duplicate
// reminder — never to decide whether the reminder is on.
async function findScheduledBrief() {
  try {
    const list = await Notifications.getAllScheduledNotificationsAsync();
    return (
      (list || []).find(
        (n) => n && n.content && n.content.data && n.content.data.screen === NOTIF_DATA.screen
      ) || null
    );
  } catch (_e) {
    return null;
  }
}

export async function getReminderInfo() {
  if (!supported()) {
    return { supported: false, scheduled: false, nextTrigger: null, permission: { status: 'unsupported' } };
  }

  let scheduled = false;
  let id = null;
  let mode = 'daily';
  let armedAt = 0;
  try {
    scheduled = (await AsyncStorage.getItem(ON_KEY)) === '1';
    id = await AsyncStorage.getItem(ID_KEY);
    mode = (await AsyncStorage.getItem(MODE_KEY)) || 'daily';
    armedAt = Number(await AsyncStorage.getItem(AT_KEY)) || 0;
  } catch (_e) {
    scheduled = false;
  }

  const permission = await getPermissionSummary();
  const found = scheduled ? await findScheduledBrief() : null;

  // The alarm is missing from the OS list (fresh install, reboot, OS cleanup):
  // ask the caller to re-arm instead of pretending it is off.
  const needsRearm = scheduled && !found && permission.granted;

  let nextTrigger = null;
  if (scheduled) {
    if (found) {
      try {
        const ts = await Notifications.getNextTriggerDateAsync(found.trigger);
        nextTrigger = typeof ts === 'number' ? ts : null;
      } catch (_e) {
        nextTrigger = null;
      }
    }
    if (!nextTrigger && mode === 'daily') {
      nextTrigger = nextReminderDate().getTime();
    }
    if (!nextTrigger && armedAt) nextTrigger = armedAt;
  }

  return { supported: true, scheduled, id, mode, nextTrigger, needsRearm, permission };
}

export async function scheduleMorningReminder() {
  if (!supported()) return { ok: false, reason: 'unsupported' };
  try {
    const perm = await ensurePermission();
    if (!perm.ok) return perm;

    // Drop any earlier reminder so only one is pending.
    const existing = await findScheduledBrief();
    if (existing) await Notifications.cancelScheduledNotificationAsync(existing.identifier).catch(() => {});

    const content = {
      title: 'Morning Brief taiyar hai',
      body: 'Aaj ki report kholo: buy / sell setups, SL, targets aur rules.',
      data: NOTIF_DATA,
    };

    let id = null;
    let mode = 'daily';
    try {
      id = await Notifications.scheduleNotificationAsync({
        content,
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DAILY,
          hour: REMINDER_HOUR,
          minute: REMINDER_MINUTE,
        },
      });
    } catch (_dailyErr) {
      // Some Android builds refuse a daily wall-clock trigger. Fall back to one
      // alarm for the next 08:45; it is re-armed the next time the app opens.
      mode = 'once';
      id = await Notifications.scheduleNotificationAsync({
        content,
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: nextReminderDate(),
        },
      });
    }

    if (!id) return { ok: false, reason: 'schedule-returned-nothing' };

    await AsyncStorage.setItem(ID_KEY, id);
    await AsyncStorage.setItem(MODE_KEY, mode);
    await AsyncStorage.setItem(AT_KEY, String(Date.now()));
    await AsyncStorage.setItem(ON_KEY, '1');
    return { ok: true, id, mode };
  } catch (e) {
    return { ok: false, reason: e?.message || 'error' };
  }
}

export async function cancelMorningReminder() {
  if (!supported()) return { ok: false, reason: 'unsupported' };
  try {
    const stored = await AsyncStorage.getItem(ID_KEY);
    const found = await findScheduledBrief();
    if (found) await Notifications.cancelScheduledNotificationAsync(found.identifier).catch(() => {});
    if (stored && stored !== found?.identifier) {
      await Notifications.cancelScheduledNotificationAsync(stored).catch(() => {});
    }
    await AsyncStorage.removeItem(ID_KEY);
    await AsyncStorage.removeItem(MODE_KEY);
    await AsyncStorage.removeItem(AT_KEY);
    await AsyncStorage.removeItem(ON_KEY);
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e?.message || 'error' };
  }
}

export async function openNotificationSettings() {
  try {
    await Linking.openSettings();
    return true;
  } catch (_e) {
    return false;
  }
}
