const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  getState: () => ipcRenderer.invoke('get-state'),
  getQr: (addressIndex) => ipcRenderer.invoke('get-qr', addressIndex),
  onState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('state', listener);
    return () => ipcRenderer.removeListener('state', listener);
  },
  onUpdateStatus: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on('update-status', listener);
    return () => ipcRenderer.removeListener('update-status', listener);
  },
  openDeviceFolder: (deviceName) => ipcRenderer.invoke('open-device-folder', deviceName),
  listDir: (dirPath) => ipcRenderer.invoke('list-dir', dirPath),
  createFolder: (parentPath, name) => ipcRenderer.invoke('create-folder', parentPath, name),
  setFolderPath: (folderPath) => ipcRenderer.invoke('set-folder-path', folderPath),
  regenerateCode: () => ipcRenderer.invoke('regenerate-code'),
  setWatermark: (enabled) => ipcRenderer.invoke('set-watermark', enabled),
  setAutoStart: (enabled) => ipcRenderer.invoke('set-auto-start', enabled),
  revokeDevice: (deviceId) => ipcRenderer.invoke('revoke-device', deviceId),
  listFiles: (query) => ipcRenderer.invoke('list-files', query),
  openFile: (relPath) => ipcRenderer.invoke('open-file', relPath),
  showInFolder: (relPath) => ipcRenderer.invoke('show-in-folder', relPath),
  checkUpdates: () => ipcRenderer.invoke('check-updates'),
  downloadUpdate: () => ipcRenderer.invoke('download-update'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  allowFirewall: () => ipcRenderer.invoke('allow-firewall'),
  copyText: (text) => ipcRenderer.invoke('copy-text', text),
});
