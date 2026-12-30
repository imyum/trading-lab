const { contextBridge, ipcRenderer } = require("electron")

contextBridge.exposeInMainWorld("tradingLab", {
  readSession: () => ipcRenderer.invoke("read-session"),
  writeSession: text => ipcRenderer.invoke("write-session", text),
  theme: light => ipcRenderer.send("theme", light === true),
  updateState: () => ipcRenderer.invoke("update-state"),
  setAutomatic: value => ipcRenderer.invoke("auto-update", value),
  checkUpdate: () => ipcRenderer.invoke("check-update"),
  onUpdate: handler => { ipcRenderer.on("update-status", (_, state) => handler(state)) },
  restart: () => ipcRenderer.send("restart")
})
