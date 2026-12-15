const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  getState: () => ipcRenderer.invoke('get-state'),
  onState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('state', listener);
    return () => ipcRenderer.removeListener('state', listener);
  },
  openFolder: () => ipcRenderer.invoke('open-folder'),
  chooseFolder: () => ipcRenderer.invoke('choose-folder'),
  copyText: (text) => ipcRenderer.invoke('copy-text', text),
});
