'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('DesktopBridge', {
  saveTextFile: (filename, content, mime) =>
    ipcRenderer.invoke('dka:save-text-file', { filename, content, mime }),
  loadState: () => ipcRenderer.invoke('dka:load-state'),
  saveState: (data) => ipcRenderer.invoke('dka:save-state', data),
  platform: process.platform,
});
