const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('soundwave', {
  status: () => ipcRenderer.invoke('audio', 'status'),
  start: (outputs) => ipcRenderer.invoke('audio', 'start', outputs),
  configure: (outputs) => ipcRenderer.invoke('audio', 'configure', outputs),
  stop: () => ipcRenderer.invoke('audio', 'stop'),
  settings: () => ipcRenderer.invoke('sound-settings'),
  bluetooth: () => ipcRenderer.invoke('bluetooth-settings'),
  virtualDeviceSetup: () => ipcRenderer.invoke('virtual-device-setup'),
});
