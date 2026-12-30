const { app, BrowserWindow, Menu, dialog, ipcMain, nativeTheme, shell } = require("electron")
const path = require("node:path")
const { existsSync } = require("node:fs")
const { setTimeout: delay } = require("node:timers/promises")
const { startService, journalPath } = require("./service.cjs")
const { openSession } = require("./session.cjs")
const { createUpdates } = require("./updates.cjs")

const overlay = light => ({
  color: light ? "#ececee" : "#202124",
  symbolColor: light ? "#17181b" : "#f4f4f5",
  height: 40
})
const background = light => light ? "#f6f6f6" : "#121212"
const webHosts = new Set(["tradingview.com", "www.tradingview.com", "cn.tradingview.com", "www.okx.com"])
let service
let win
let closing = false
let checking = false

async function closeSafely(install) {
  if (checking || closing || !win || win.isDestroyed()) return
  checking = true
  try {
    const contents = win.webContents
    let skipSession = false
    while (!contents.isCrashed() && !contents.isLoadingMainFrame()) {
      const status = await contents.executeJavaScript(`window.workbenchClose?.(${skipSession}) ?? "ready"`)
      if (status === "ready") break
      if (status === "session-failed") {
        const { response } = await dialog.showMessageBox(win, {
          type: "warning", buttons: ["返回", "仍然退出"], cancelId: 0,
          message: "无法保存标签页和新标签页布局。",
          detail: "请检查档案目录的写入权限和磁盘空间。继续退出将丢失最近的界面调整。"
        })
        if (response !== 1) return
        // Still run the normal diary, research and order save checks.
        skipSession = true
        continue
      }
      if (status !== "saving") return
      await delay(80)
    }
    closing = true
    win.hide()
    await service.stop()
    if (install) {
      install()
      // In case the installer cannot start, don't leave a hidden, stopped client.
      setTimeout(() => app.quit(), 3000).unref()
    } else win.destroy()
  } catch (error) {
    if (win && !win.isDestroyed()) {
      win.show()
      dialog.showErrorBox("无法安全退出", error.message)
    }
    closing = false
  } finally { checking = false }
}

function bindWindow(url, session, installed) {
  const contents = win.webContents
  const trusted = event => event.senderFrame === contents.mainFrame && contents.getURL() === url
  const updates = createUpdates(app.getPath("userData"),
    installed ? require("electron-updater").autoUpdater : null, state => {
      if (!contents.isDestroyed() && contents.getURL() === url) contents.send("update-status", state)
    })
  ipcMain.handle("update-state", event => trusted(event) ? updates.state() : undefined)
  ipcMain.handle("auto-update", (event, value) => trusted(event) && updates.setAutomatic(value))
  ipcMain.handle("check-update", event => trusted(event) ? updates.check() : undefined)
  ipcMain.on("restart", event => {
    if (trusted(event)) updates.restart(closeSafely)
  })
  ipcMain.handle("read-session", event => trusted(event) ? session.read() : undefined)
  ipcMain.handle("write-session", (event, text) => trusted(event) && session.write(text))
  contents.on("will-navigate", event => event.preventDefault())
  contents.setWindowOpenHandler(({ url: target }) => {
    if (URL.canParse(target)) {
      const link = new URL(target)
      if (link.protocol === "https:" && webHosts.has(link.hostname) && !link.username && !link.password && !link.port)
        shell.openExternal(link.href).catch(() => {})
    }
    return { action: "deny" }
  })
  contents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
  ipcMain.on("theme", (event, light) => {
    if (!trusted(event) || typeof light !== "boolean") return
    nativeTheme.themeSource = light ? "light" : "dark"
    win.setBackgroundColor(background(light))
    win.setTitleBarOverlay(overlay(light))
  })
  win.on("close", event => {
    if (!closing) {
      event.preventDefault()
      void closeSafely()
    }
  })
  return updates
}

async function start() {
  Menu.setApplicationMenu(null)
  const uninstaller = "Uninstall " + path.basename(process.execPath)
  const installed = app.isPackaged && existsSync(path.join(path.dirname(process.execPath), uninstaller))
  const dataDir = journalPath(process.argv, process.env, installed)
    || path.join(process.env.LOCALAPPDATA, "TradingLab", "data")
  service = startService(app.isPackaged, dataDir)
  const { url, light } = await service.ready
  nativeTheme.themeSource = light ? "light" : "dark"
  win = new BrowserWindow({
    title: "Trading Lab", width: 1520, height: 960, minWidth: 940, minHeight: 640,
    show: false, autoHideMenuBar: true, backgroundColor: background(light),
    icon: path.join(app.getAppPath(), "studio", "trading-lab.ico"),
    titleBarStyle: "hidden", titleBarOverlay: overlay(light),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      nodeIntegration: false, contextIsolation: true, sandbox: true,
      devTools: !app.isPackaged, spellcheck: false
    }
  })
  const updates = bindWindow(url, openSession(path.resolve(dataDir)), installed)
  service.exited.then(() => {
    if (!closing && !win.isDestroyed()) {
      dialog.showErrorBox("Trading Lab", "本地服务意外退出。请重新打开应用，核对最近的保存。")
      win.destroy()
    }
  })
  win.once("ready-to-show", () => win.show())
  await win.loadURL(url)
  updates.start()
}
app.setAppUserModelId("com.imyum.tradinglab")
app.on("window-all-closed", () => app.quit())
app.on("will-quit", () => service?.stop())
app.whenReady().then(start).catch(async error => {
  closing = true
  await service?.stop()
  dialog.showErrorBox("Trading Lab 启动失败", error.message)
  app.exit(1)
})
