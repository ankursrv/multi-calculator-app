import { Platform } from 'react-native';
import { runAutoBackup } from './pcAutoBackup';

export const PC_AUTO_BACKUP_TASK = 'PC_CLAUDE_AUTO_BACKUP_TASK';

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
    if (enabled && !isRegistered) {
      await BackgroundTask.registerTaskAsync(PC_AUTO_BACKUP_TASK, {
        minimumInterval: 15 * 60, // 15 minutes (OS minimum)
      });
    } else if (!enabled && isRegistered) {
      await BackgroundTask.unregisterTaskAsync(PC_AUTO_BACKUP_TASK);
    }
    return { supported: true, registered: !!enabled };
  } catch {
    return { supported: false };
  }
}
