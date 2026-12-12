const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('productivioDesktop', {
  getVersion: () => ipcRenderer.invoke('productivio:app:get-version'),
  getCapabilities: () => ipcRenderer.invoke('productivio:updates:get-capabilities'),
  getUpdateState: () => ipcRenderer.invoke('productivio:updates:get-state'),
  checkForUpdates: () => ipcRenderer.invoke('productivio:updates:check'),
  installUpdate: () => ipcRenderer.send('productivio:updates:install'),
  onUpdateStatus: callback => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('productivio:updates:status', listener);
    return () => ipcRenderer.removeListener('productivio:updates:status', listener);
  },
});
