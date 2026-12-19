import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { runAutoBackup } from './pcAutoBackup';

export const PC_AUTO_BACKUP_TASK = 'PC_CLOUD_AUTO_BACKUP_TASK';
const BG_INTERVAL_MINUTES = 15; // expo-background-task expects minutes (OS minimum = 15)
const BG_REG_VERSION_KEY = '@pc_bg_task_interval_v2';

let TaskManager = null;
let BackgroundTask = null;

if (Platform.OS !== 'web') {
  try {
    TaskManager = require('expo-task-manager');
    BackgroundTask = require('expo-background-task');
  } catch {
    TaskManager = null;
    BackgroundTask = null;
  }
}

// Task must be defined at module scope for OS background execution (WorkManager / BGTaskScheduler).
if (TaskManager && BackgroundTask && typeof TaskManager.defineTask === 'function') {
  try {
    if (!TaskManager.isTaskDefined(PC_AUTO_BACKUP_TASK)) {
      TaskManager.defineTask(PC_AUTO_BACKUP_TASK, async () => {
        try {
          const res = await runAutoBackup({ background: true });
          if (res && res.failed > 0 && res.uploaded === 0) {
            return BackgroundTask.BackgroundTaskResult.Failed;
          }
          return BackgroundTask.BackgroundTaskResult.Success;
        } catch {
          return BackgroundTask.BackgroundTaskResult.Failed;
        }
      });
    }
  } catch {
    // Safe fallback in Expo Go or environments where task manager is unavailable.
  }
}

export async function syncBackgroundTaskRegistration(enabled) {
  if (Platform.OS === 'web' || !TaskManager || !BackgroundTask) {
    return { supported: false };
  }
  try {
    const isRegistered = await TaskManager.isTaskRegisteredAsync(PC_AUTO_BACKUP_TASK);
    if (enabled) {
      // Earlier builds passed 15 * 60 (900 minutes = 15h); re-register once so
      // existing installs switch cleanly to the 15-minute WorkManager interval.
      let migrated = false;
      try {
        migrated = (await AsyncStorage.getItem(BG_REG_VERSION_KEY)) === String(BG_INTERVAL_MINUTES);
      } catch {
        migrated = false;
      }
      if (isRegistered && !migrated) {
        await BackgroundTask.unregisterTaskAsync(PC_AUTO_BACKUP_TASK).catch(() => {});
      }
      if (!isRegistered || !migrated) {
        await BackgroundTask.registerTaskAsync(PC_AUTO_BACKUP_TASK, {
          minimumInterval: BG_INTERVAL_MINUTES,
        });
        await AsyncStorage.setItem(BG_REG_VERSION_KEY, String(BG_INTERVAL_MINUTES)).catch(() => {});
      }
    } else if (isRegistered) {
      await BackgroundTask.unregisterTaskAsync(PC_AUTO_BACKUP_TASK);
    }
    return { supported: true, registered: !!enabled };
  } catch {
    return { supported: false };
  }
}
