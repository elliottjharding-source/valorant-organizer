const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desk', {
  loadData: () => ipcRenderer.sendSync('store:load'),
  saveData: s => ipcRenderer.send('store:save', s),
  hostStatus: () => ipcRenderer.invoke('host:status'),
  hostStart: opts => ipcRenderer.invoke('host:start', opts),
  hostStop: () => ipcRenderer.invoke('host:stop'),
  hostSet: o => ipcRenderer.invoke('host:set', o),
  openFolder: () => ipcRenderer.invoke('open:data')
});
