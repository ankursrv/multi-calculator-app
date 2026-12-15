import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { loadBackupPrefs } from '../lib/pcBackup';
import { runAutoBackup } from '../lib/pcAutoBackup';
import { syncBackgroundTaskRegistration } from '../lib/pcBackgroundTask';

// Headless component. Registers OS background sync and runs auto backup when
// the app opens or returns to the foreground.
export default function PcAutoBackupRunner() {
  const busyRef = useRef(false);

  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    let timer = null;

    loadBackupPrefs()
      .then((prefs) =>
        syncBackgroundTaskRegistration(!!(prefs.autoBackupEnabled && prefs.backgroundSyncEnabled))
      )
      .catch(() => {});

    const run = async () => {
      if (busyRef.current) return;
      busyRef.current = true;
      try {
        await runAutoBackup();
      } catch {
        // Auto backup is best effort. Manual backup shows errors.
      } finally {
        busyRef.current = false;
      }
    };

    timer = setTimeout(run, 2500);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        clearTimeout(timer);
        timer = setTimeout(run, 1200);
      }
    });

    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, []);

  return null;
}
