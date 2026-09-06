const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("jarvisDesktop", {
  getAppInfo: () => ipcRenderer.invoke("get-app-info"),
  minimizeToTray: () => ipcRenderer.invoke("minimize-to-tray"),
  minimizeWindow: () => ipcRenderer.invoke("minimize-window"),
  enterFloatingMode: (rx, ry) => ipcRenderer.invoke("enter-floating-mode", rx, ry),
  dragWindow: (dx, dy) => ipcRenderer.invoke("drag-window", dx, dy),
  exitFloatingMode: () => ipcRenderer.invoke("exit-floating-mode"),
  restoreWindow: () => ipcRenderer.invoke("restore-window"),
  onTrayRestore: (callback) => ipcRenderer.on("tray-restore", callback),
  platform: process.platform,
});
