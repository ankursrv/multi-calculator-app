const { app, BrowserWindow, ipcMain, shell, clipboard, dialog, Tray, Menu } = require('electron');
const { autoUpdater } = require('electron-updater');
const fs = require('fs');
const path = require('path');
const { createBackupServer } = require('./server');

let mainWindow = null;
let backupServer = null;
let config = null;
let tray = null;
let isQuitting = false;
let trayHintShown = false;
let updateTimer = null;
let updatePromptShown = false;

function configPath() {
  return path.join(app.getPath('userData'), 'config.json');
}

function defaultReceiveDir() {
  return path.join(app.getPath('documents'), 'PC Claude Backup');
}

function generatePairCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function loadConfig() {
  const next = { receiveDir: defaultReceiveDir(), pairCode: '' };
  try {
    const raw = fs.readFileSync(configPath(), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.receiveDir === 'string' && parsed.receiveDir.trim()) {
      next.receiveDir = parsed.receiveDir.trim();
    }
    if (parsed && /^\d{6}$/.test(String(parsed.pairCode || ''))) {
      next.pairCode = String(parsed.pairCode);
    }
  } catch {
    // first run or bad config
  }
  if (!next.pairCode) next.pairCode = generatePairCode();
  saveConfig(next);
  return next;
}

function saveConfig(next) {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(
      configPath(),
      JSON.stringify({ receiveDir: next.receiveDir, pairCode: next.pairCode }, null, 2),
      'utf8'
    );
  } catch {
    // settings still work for this session
  }
}

function sendState(state) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('state', state);
  }
}

async function startServer() {
  backupServer = createBackupServer({
    receiveDir: config.receiveDir,
    pairCode: config.pairCode,
    port: 47800,
    version: app.getVersion(),
    onUpdate: sendState,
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
  tray.setToolTip('PC Claude Backup - running in background');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open PC Claude Backup', click: showMainWindow },
      { type: 'separator' },
      {
        label: 'Quit PC Claude Backup',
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
    title: 'PC Claude Backup update',
    message: 'A new version is ready to install.',
    detail: 'Restart PC Claude Backup now to install the update. If you choose Later, it installs when you quit the app.',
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
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('error', (err) => {
    console.error('Auto update error:', err?.message || err);
  });
  autoUpdater.on('update-downloaded', () => {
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

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 680,
    minWidth: 760,
    minHeight: 560,
    backgroundColor: '#0B1220',
    title: 'PC Claude Backup',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.on('close', (event) => {
    if (isQuitting) return;
    // Keep the server alive so phone backup continues in the background.
    event.preventDefault();
    mainWindow.hide();
    if (process.platform === 'win32' && tray && !trayHintShown) {
      trayHintShown = true;
      tray.displayBalloon({
        title: 'PC Claude Backup is still running',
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
    ipcMain.handle('get-state', () => backupServer?.getState() || { running: false });
    ipcMain.handle('open-folder', async () => {
      if (!config?.receiveDir) return { ok: false };
      const err = await shell.openPath(config.receiveDir);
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
        return { ok: false, canceled: true, state: backupServer.getState() };
      }
      try {
        config.receiveDir = res.filePaths[0];
        saveConfig(config);
        const state = await backupServer.setReceiveDir(config.receiveDir);
        sendState(state);
        return { ok: true, state };
      } catch (err) {
        return { ok: false, error: err?.message || 'Folder could not be changed.' };
      }
    });
    ipcMain.handle('copy-text', (_event, text) => {
      clipboard.writeText(String(text || ''));
      return true;
    });

    config = loadConfig();
    try {
      await startServer();
    } catch (err) {
      console.error('Backup server failed to start:', err);
      dialog.showErrorBox(
        'PC Claude Backup',
        'The backup server could not start. Close other apps using port 47800 and open PC Claude Backup again.'
      );
    }
    createTray();
    createWindow();
    setupAutoUpdater();

    app.on('activate', () => {
      showMainWindow();
    });
  });

  app.on('window-all-closed', () => {
    // The tray icon keeps the app and backup server alive until Quit.
  });

  app.on('before-quit', () => {
    isQuitting = true;
    if (updateTimer) {
      clearInterval(updateTimer);
      updateTimer = null;
    }
    if (backupServer) backupServer.stop().catch(() => {});
  });
}
