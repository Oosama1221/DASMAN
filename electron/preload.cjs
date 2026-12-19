const { contextBridge, ipcRenderer } = require('electron');

let cachedServerUrl = '';
try {
  cachedServerUrl = ipcRenderer.sendSync('config:get-server-url-sync') || '';
} catch {
  cachedServerUrl = '';
}

contextBridge.exposeInMainWorld('dasmanDesktop', {
  isElectron: true,
  isLocalProxy: true,
  minimize: () => ipcRenderer.send('window:minimize'),
  maximize: () => ipcRenderer.send('window:maximize'),
  close: () => ipcRenderer.send('window:close'),
  getServerUrl: () => cachedServerUrl,
  setServerUrl: async (url) => {
    const res = await ipcRenderer.invoke('config:set-server-url', url);
    if (res && res.ok) {
      cachedServerUrl = res.serverUrl;
    }
    return res;
  },
});
