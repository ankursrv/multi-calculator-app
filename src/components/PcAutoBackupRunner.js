import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { loadBackupPrefs, loadConnection } from '../lib/pcBackup';
import { runAutoBackup } from '../lib/pcAutoBackup';
import { syncBackgroundTaskRegistration } from '../lib/pcBackgroundTask';

// Headless component. Registers OS background sync (only when a PC is paired)
// and runs auto backup when the app opens or returns to the foreground.
export default function PcAutoBackupRunner() {
  const busyRef = useRef(false);

  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    let timer = null;
    let bgTimer = null;

    const ensureBgRegistration = async () => {
      try {
        const [prefs, conn] = await Promise.all([loadBackupPrefs(), loadConnection()]);
        const shouldEnable = !!(conn && prefs.autoBackupEnabled && prefs.backgroundSyncEnabled);
        await syncBackgroundTaskRegistration(shouldEnable);
      } catch {
        // Background registration is best effort.
      }
    };

    bgTimer = setTimeout(ensureBgRegistration, 2000);

    const run = async () => {
      if (busyRef.current) return;
      busyRef.current = true;
      try {
        await ensureBgRegistration();
        await runAutoBackup();
      } catch {
        // Auto backup is best effort. Manual backup shows errors.
      } finally {
        busyRef.current = false;
      }
    };

    timer = setTimeout(run, 3000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        clearTimeout(timer);
        timer = setTimeout(run, 1500);
      } else if (state === 'background' || state === 'inactive') {
        ensureBgRegistration();
      }
    });

    return () => {
      clearTimeout(bgTimer);
      clearTimeout(timer);
      sub.remove();
    };
  }, []);

  return null;
}
