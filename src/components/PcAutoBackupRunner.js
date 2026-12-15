import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { runAutoBackup } from '../lib/pcAutoBackup';

// Headless component. Runs auto backup when the app opens and when it comes
// back to the foreground. It never blocks the UI.
export default function PcAutoBackupRunner() {
  const busyRef = useRef(false);

  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    let timer = null;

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
