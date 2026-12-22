const { app, BrowserWindow, ipcMain, shell, clipboard, dialog, Tray, Menu } = require('electron');
const { autoUpdater } = require('electron-updater');
const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');
const QRCode = require('qrcode');
const { createBackupServer } = require('./server');

let mainWindow = null;
let backupServer = null;
let config = null;
let tray = null;
let isQuitting = false;
let trayHintShown = false;
let updateTimer = null;
let updatePromptShown = false;
let lastUpdateStatus = { status: 'idle', message: '' };

function configPath() {
  return path.join(app.getPath('userData'), 'config.json');
}

function defaultReceiveDir() {
  return path.join(app.getPath('documents'), 'PC Cloud Backup');
}

function generatePairCode() {
  return String(crypto.randomInt(100000, 1000000));
}

function readConfigFile(target) {
  try {
    return JSON.parse(fs.readFileSync(target, 'utf8'));
  } catch {
    return null;
  }
}

function loadConfig() {
  const next = {
    receiveDir: defaultReceiveDir(),
    pairCode: '',
    serverId: '',
    watermarkEnabled: false,
    autoStart: true,
    pairedDevices: [],
  };
  // Main config first, then the .bak copy refreshed on every save: a crash
  // mid-write must not reset pair code/devices/folder to defaults.
  const parsed = readConfigFile(configPath()) || readConfigFile(`${configPath()}.bak`);
  if (parsed) {
    if (typeof parsed.receiveDir === 'string' && parsed.receiveDir.trim()) {
      next.receiveDir = parsed.receiveDir.trim();
    }
    if (parsed && /^\d{6}$/.test(String(parsed.pairCode || ''))) {
      next.pairCode = String(parsed.pairCode);
    }
    if (parsed && typeof parsed.serverId === 'string' && parsed.serverId.trim()) {
      next.serverId = parsed.serverId.trim();
    }
    if (parsed && typeof parsed.watermarkEnabled === 'boolean') {
      next.watermarkEnabled = parsed.watermarkEnabled;
    }
    if (parsed && typeof parsed.autoStart === 'boolean') {
      next.autoStart = parsed.autoStart;
    }
    if (Array.isArray(parsed.pairedDevices)) {
      next.pairedDevices = parsed.pairedDevices.filter((d) => d && d.id && d.token);
    }
  }
  if (!next.pairCode) next.pairCode = generatePairCode();
  if (!next.serverId) next.serverId = crypto.randomUUID();
  saveConfig(next);
  return next;
}

function saveConfig(next) {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    const target = configPath();
    const tmp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(
      tmp,
      JSON.stringify(
        {
          receiveDir: next.receiveDir,
          pairCode: next.pairCode,
          serverId: next.serverId,
          watermarkEnabled: !!next.watermarkEnabled,
          autoStart: !!next.autoStart,
          pairedDevices: Array.isArray(next.pairedDevices) ? next.pairedDevices : [],
        },
        null,
        2
      ),
      'utf8'
    );
    // Atomic replace (never a truncated half-written config), then refresh
    // the .bak fallback that loadConfig recovers from.
    fs.renameSync(tmp, target);
    try {
      fs.copyFileSync(target, `${target}.bak`);
    } catch {
      // backup copy is best-effort; the main config is already saved
    }
  } catch {
    // settings still work for this session
  }
}

function applyAutoStartSetting(enabled) {
  if (!app.isPackaged) return;
  try {
    app.setLoginItemSettings({
      openAtLogin: !!enabled,
      args: ['--hidden'],
    });
  } catch {
    // ignore on unsupported platforms
  }
}

function enrichState(raw) {
  return {
    ...(raw || {}),
    autoStart: !!config?.autoStart,
    isPackaged: app.isPackaged,
    updateStatus: lastUpdateStatus,
  };
}

function sendState(state) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('state', enrichState(state));
  }
}

function sendUpdateStatus(next) {
  lastUpdateStatus = next;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('update-status', next);
  }
}

async function startServer() {
  backupServer = createBackupServer({
    receiveDir: config.receiveDir,
    metaDir: app.getPath('userData'),
    pairCode: config.pairCode,
    serverId: config.serverId,
    watermarkEnabled: config.watermarkEnabled,
    pairedDevices: config.pairedDevices,
    port: 47800,
    version: app.getVersion(),
    onUpdate: sendState,
    onPairedDevicesChange: (devices) => {
      config.pairedDevices = devices;
      saveConfig(config);
    },
  });
  await backupServer.start();
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createTray() {
  if (tray) return;
  tray = new Tray(path.join(__dirname, 'assets', 'tray.png'));
  tray.setToolTip('CloudVault PC - running in background');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open CloudVault PC', click: showMainWindow },
      {
        label: 'Open Backup Folder',
        click: () => {
          if (config?.receiveDir) shell.openPath(config.receiveDir);
        },
      },
      { type: 'separator' },
      {
        label: 'Quit CloudVault PC',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ])
  );
  tray.on('click', showMainWindow);
  tray.on('double-click', showMainWindow);
}

function promptToInstallUpdate() {
  if (updatePromptShown) return;
  updatePromptShown = true;
  showMainWindow();
  const options = {
    type: 'info',
    title: 'PC Cloud Backup update',
    message: 'A new version is ready to install.',
    detail: 'Restart PC Cloud Backup now to install the update. If you choose Later, it installs when you quit the app.',
    buttons: ['Restart and install', 'Later'],
    defaultId: 0,
    cancelId: 1,
  };
  const target = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
  const shown = target ? dialog.showMessageBox(target, options) : dialog.showMessageBox(options);
  shown
    .then((res) => {
      if (res && res.response === 0) {
        isQuitting = true;
        autoUpdater.quitAndInstall();
      }
    })
    .catch(() => {});
}

function setupAutoUpdater() {
  if (!app.isPackaged) {
    sendUpdateStatus({ status: 'dev', message: 'Updates run in packaged installer builds.' });
    return;
  }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => {
    sendUpdateStatus({ status: 'checking', message: 'Checking for updates...' });
  });
  autoUpdater.on('update-available', (info) => {
    sendUpdateStatus({ status: 'available', message: `Downloading v${info?.version || ''}...` });
  });
  autoUpdater.on('update-not-available', () => {
    sendUpdateStatus({ status: 'latest', message: 'You are on the latest version.' });
  });
  autoUpdater.on('download-progress', (p) => {
    const pct = Math.round(Number(p?.percent) || 0);
    sendUpdateStatus({ status: 'downloading', message: `Downloading update (${pct}%)...`, percent: pct });
  });
  autoUpdater.on('error', (err) => {
    console.error('Auto update error:', err?.message || err);
    sendUpdateStatus({ status: 'error', message: 'Could not check for updates right now.' });
  });
  autoUpdater.on('update-downloaded', () => {
    sendUpdateStatus({ status: 'ready', message: 'Update downloaded. Restart to install.' });
    promptToInstallUpdate();
  });

  const check = () => {
    autoUpdater.checkForUpdates().catch((err) => {
      console.error('Update check failed:', err?.message || err);
    });
  };
  updateTimer = setInterval(check, 6 * 60 * 60 * 1000);
  setTimeout(check, 5000);
}

function resolveInsideReceiveDir(relPath) {
  if (!config?.receiveDir || !relPath) return null;
  const raw = String(relPath);
  if (raw.includes('\0')) return null;
  const parts = raw.replace(/^[\\/]+/, '').split(/[\\/]+/).filter(Boolean);
  if (!parts.length) return null;
  const root = path.resolve(config.receiveDir);
  const target = path.resolve(root, ...parts);
  const rel = path.relative(root, target);
  if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) return null;
  try {
    if (fs.existsSync(target)) {
      const realRoot = fs.realpathSync(root);
      const realTarget = fs.realpathSync(target);
      const realRel = path.relative(realRoot, realTarget);
      if (!realRel || realRel === '..' || realRel.startsWith('..' + path.sep) || path.isAbsolute(realRel)) return null;
    }
  } catch {
    return null;
  }
  return target;
}

function createWindow() {
  const iconPath = path.join(__dirname, 'assets', 'icon.ico');
  mainWindow = new BrowserWindow({
    width: 980,
    height: 740,
    minWidth: 780,
    minHeight: 580,
    backgroundColor: '#e4e9f0',
    title: 'CloudVault PC',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    try {
      const dest = fileURLToPath(new URL(url));
      const allowed = path.resolve(path.join(__dirname, 'index.html'));
      if (path.resolve(dest) !== allowed) event.preventDefault();
    } catch {
      event.preventDefault();
    }
  });
  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.on('close', (event) => {
    if (isQuitting) return;
    event.preventDefault();
    mainWindow.hide();
    if (process.platform === 'win32' && tray && !trayHintShown) {
      trayHintShown = true;
      tray.displayBalloon({
        title: 'CloudVault PC is still running',
        content: 'Phone backup continues. Open the tray icon to show the app again.',
      });
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });

  app.whenReady().then(async () => {
    ipcMain.handle('get-state', async () => {
      if (!backupServer) return enrichState({ running: false });
      await backupServer.refreshDiskStats().catch(() => {});
      return enrichState(backupServer.getState());
    });

    ipcMain.handle('get-qr', async (_event, addressIndex) => {
      if (!backupServer) return { ok: false };
      const st = backupServer.getState();
      const idx = Number.isInteger(Number(addressIndex)) && Number(addressIndex) >= 0 ? Number(addressIndex) : 0;
      const primaryUrl = st.addresses?.[idx]?.url || st.addresses?.[0]?.url || st.hostUrl || '';
      if (!primaryUrl) return { ok: false, error: 'No Wi-Fi address found.' };
      const payload = JSON.stringify({
        app: st.app,
        serverId: st.serverId,
        url: primaryUrl,
        hostUrl: st.hostUrl || '',
        code: st.pairCode,
      });
      const dataUrl = await QRCode.toDataURL(payload, {
        width: 240,
        margin: 1,
        color: { dark: '#0B1220', light: '#FFFFFF' },
      });
      return { ok: true, dataUrl, primaryUrl };
    });

    ipcMain.handle('open-folder', async () => {
      if (!config?.receiveDir) return { ok: false };
      const err = await shell.openPath(config.receiveDir);
      return { ok: !err, error: err || '' };
    });

    ipcMain.handle('open-device-folder', async (_event, deviceName) => {
      const target = resolveInsideReceiveDir(deviceName);
      if (!target || !fs.existsSync(target)) return { ok: false, error: 'Device folder not created yet.' };
      const err = await shell.openPath(target);
      return { ok: !err, error: err || '' };
    });

    ipcMain.handle('choose-folder', async () => {
      if (!backupServer) return { ok: false, error: 'Server is not ready.' };
      const res = await dialog.showOpenDialog(mainWindow, {
        title: 'Choose backup folder',
        defaultPath: config?.receiveDir || defaultReceiveDir(),
        properties: ['openDirectory', 'createDirectory'],
      });
      if (res.canceled || !res.filePaths || !res.filePaths[0]) {
        return { ok: false, canceled: true, state: enrichState(backupServer.getState()) };
      }
      try {
        config.receiveDir = res.filePaths[0];
        saveConfig(config);
        const state = await backupServer.setReceiveDir(config.receiveDir);
        sendState(state);
        return { ok: true, state: enrichState(state) };
      } catch (err) {
        return { ok: false, error: err?.message || 'Folder could not be changed.' };
      }
    });

    ipcMain.handle('regenerate-code', () => {
      if (!backupServer) return { ok: false };
      const nextCode = generatePairCode();
      config.pairCode = nextCode;
      saveConfig(config);
      const state = backupServer.setPairCode(nextCode);
      sendState(state);
      return { ok: true, state: enrichState(state) };
    });

    ipcMain.handle('set-watermark', (_event, enabled) => {
      if (!backupServer) return { ok: false };
      config.watermarkEnabled = !!enabled;
      saveConfig(config);
      const state = backupServer.setWatermarkEnabled(config.watermarkEnabled);
      sendState(state);
      return { ok: true, state: enrichState(state) };
    });

    ipcMain.handle('set-auto-start', (_event, enabled) => {
      config.autoStart = !!enabled;
      saveConfig(config);
      applyAutoStartSetting(config.autoStart);
      const state = backupServer ? backupServer.getState() : { running: false };
      sendState(state);
      return { ok: true, state: enrichState(state) };
    });

    ipcMain.handle('revoke-device', (_event, deviceId) => {
      if (!backupServer) return { ok: false };
      const state = backupServer.revokeDevice(deviceId);
      sendState(state);
      return { ok: true, state: enrichState(state) };
    });

    ipcMain.handle('list-files', (_event, query) => {
      if (!backupServer) return { total: 0, files: [] };
      return backupServer.listFilesLocal(query || {});
    });

    ipcMain.handle('open-file', async (_event, relPath) => {
      const target = resolveInsideReceiveDir(relPath);
      if (!target || !fs.existsSync(target)) return { ok: false, error: 'File not found.' };
      // Never launch executables/scripts from the backup UI: a phone can
      // upload any file type, and one click must not run it. The user can
      // still open it from Explorer via the Folder button instead.
      const EXECUTABLE_EXTS = new Set([
        '.exe', '.bat', '.cmd', '.com', '.scr', '.pif', '.msi', '.dll', '.lnk',
        '.vbs', '.vbe', '.js', '.jse', '.wsf', '.wsh', '.ps1', '.reg', '.jar',
        '.app', '.sh', '.run',
      ]);
      if (EXECUTABLE_EXTS.has(path.extname(target).toLowerCase())) {
        return { ok: false, error: 'Executable files are blocked here for safety. Use Folder to open it in Explorer.' };
      }
      const err = await shell.openPath(target);
      return { ok: !err, error: err || '' };
    });

    ipcMain.handle('show-in-folder', (_event, relPath) => {
      const target = resolveInsideReceiveDir(relPath);
      if (!target || !fs.existsSync(target)) return { ok: false, error: 'File not found.' };
      shell.showItemInFolder(target);
      return { ok: true };
    });

    ipcMain.handle('check-updates', async () => {
      if (!app.isPackaged) {
        return { ok: false, message: 'Auto-update runs in the installed Windows app.' };
      }
      try {
        await autoUpdater.checkForUpdates();
        return { ok: true };
      } catch (err) {
        return { ok: false, message: err?.message || 'Update check failed.' };
      }
    });

    ipcMain.handle('allow-firewall', async () => {
      if (process.platform !== 'win32') return { ok: false, error: 'Windows only.' };
      const port = Number(backupServer?.getState()?.port || 47800);
      if (!Number.isInteger(port) || port < 1024 || port > 65535) {
        return { ok: false, error: 'Invalid backup server port.' };
      }
      const cmd = `netsh advfirewall firewall delete rule name="PC Cloud Backup" >nul 2>&1 & netsh advfirewall firewall add rule name="PC Cloud Backup" dir=in action=allow protocol=TCP localport=${port} remoteip=localsubnet`;
      return new Promise((resolve) => {
        execFile(
          'powershell.exe',
          ['-NoProfile', '-Command', `Start-Process cmd -Verb RunAs -Wait -ArgumentList '/c ${cmd.replace(/'/g, "''")}'`],
          (err) => {
            if (err) resolve({ ok: false, error: 'Firewall permission was cancelled or failed.' });
            else resolve({ ok: true });
          }
        );
      });
    });

    ipcMain.handle('copy-text', (_event, text) => {
      clipboard.writeText(String(text || ''));
      return true;
    });

    config = loadConfig();
    applyAutoStartSetting(config.autoStart);
    try {
      await startServer();
    } catch (err) {
      console.error('Backup server failed to start:', err);
      dialog.showErrorBox(
        'PC Cloud Backup',
        'The backup server could not start. Close other apps using port 47800 and open PC Cloud Backup again.'
      );
    }
    createTray();
    const startHidden = process.argv.includes('--hidden');
    if (!startHidden) {
      createWindow();
    }
    setupAutoUpdater();

    app.on('activate', () => {
      showMainWindow();
    });
  });

  app.on('window-all-closed', () => {
    // The tray icon keeps the app and backup server alive until Quit.
  });

  app.on('before-quit', (event) => {
    isQuitting = true;
    if (updateTimer) {
      clearInterval(updateTimer);
      updateTimer = null;
    }
    if (backupServer) {
      // Wait for the server to stop cleanly so an in-flight index save or
      // upload is not cut off mid-write when the user quits.
      event.preventDefault();
      const stopping = backupServer;
      backupServer = null;
      stopping
        .stop()
        .catch(() => {})
        .finally(() => app.quit());
    }
  });
}
