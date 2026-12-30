const path = require("node:path")
const fs = require("node:fs")
const { randomUUID } = require("node:crypto")

// One setting per Windows user, independent of the current trading journal.
function createUpdates(directory, updater, notify) {
  const file = path.join(directory, "updates.json")
  let automatic = true
  let status = updater ? "idle" : "unavailable"
  let version = ""
  let started = false
  try {
    automatic = JSON.parse(fs.readFileSync(file, "utf8")).automatic === true
  } catch (error) {
    // If the file exists but cannot be read, respect a possible opt-out.
    automatic = error.code === "ENOENT"
  }

  const state = () => ({ automatic, status, version })
  function change(next, info) {
    if (status === "ready") return
    status = next
    version = info?.version || ""
    notify(state())
  }

  function setAutomatic(value) {
    if (typeof value !== "boolean") return false
    const temp = file + "." + randomUUID() + ".tmp"
    try {
      fs.writeFileSync(temp, JSON.stringify({ automatic: value }), { flag: "wx", flush: true })
      fs.renameSync(temp, file)
      automatic = value
      return true
    } catch (error) {
      if (error.code !== "EEXIST") fs.rmSync(temp, { force: true })
      return false
    }
  }

  if (updater) {
    updater.autoDownload = true
    updater.autoInstallOnAppQuit = false
    updater.allowPrerelease = false
    updater.allowDowngrade = false
    updater.logger = null
    updater.on("update-available", info => change("downloading", info))
    updater.on("update-not-available", () => change("current"))
    updater.on("update-downloaded", info => change("ready", info))
    updater.on("error", () => change("error"))
  }

  async function run() {
    try {
      const result = await updater.checkForUpdates()
      // electron-updater resolves the check before the download. Catch both.
      await result?.downloadPromise
      if (!result && status === "checking") change("error")
    } catch {
      if (status !== "error") change("error")
    }
  }
  function check() {
    if (updater && !["checking", "downloading", "ready"].includes(status)) {
      change("checking")
      void run()
    }
    return state()
  }

  return {
    state, setAutomatic, check,
    start() {
      if (started) return
      started = true
      if (automatic) check()
    },
    restart(closeSafely) {
      if (status === "ready") closeSafely(() => updater.quitAndInstall(true, true))
    }
  }
}
module.exports = { createUpdates }
