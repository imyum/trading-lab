const test = require("node:test")
const assert = require("node:assert/strict")
const { EventEmitter } = require("node:events")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { createUpdates } = require("../desktop/updates.cjs")

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "trading-lab-update-"))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const updater = new EventEmitter()
  const installs = [], states = []
  updater.quitAndInstall = (...args) => installs.push(args)
  updater.checkForUpdates = t.mock.fn(async () => ({}))
  const open = () => createUpdates(dir, updater, state => states.push(state))
  return { dir, updater, installs, states, open }
}

test("checks once on launch, suppresses duplicate checks during a download and waits for a safe restart", t => {
  const { open, updater, installs, states } = fixture(t)
  const updates = open()
  assert.equal(updates.state().automatic, true)
  updates.start()
  updates.start()
  updates.check()
  assert.equal(updater.checkForUpdates.mock.callCount(), 1)
  assert.equal(updater.autoDownload, true)
  assert.equal(updater.autoInstallOnAppQuit, false)
  assert.equal(updater.allowDowngrade, false)
  assert.equal(updater.allowPrerelease, false)
  let consent
  const close = callback => { consent = callback }
  updates.restart(close)
  assert.equal(consent, undefined)
  updater.emit("update-available", {version:"3.0.1"})
  assert.equal(updates.check().status, "downloading")
  updater.emit("update-downloaded", {version:"3.0.1"})
  assert.deepEqual(states.map(s => s.status), ["checking","downloading","ready"])
  assert.equal(updates.check().version, "3.0.1")
  assert.equal(updater.checkForUpdates.mock.callCount(), 1)
  updates.restart(close)
  assert.deepEqual(installs, [])
  consent()
  assert.deepEqual(installs, [[true,true]])
})

test("opt-out survives restarts without disabling manual checks", t => {
  const { open, updater, dir } = fixture(t)
  assert.equal(open().setAutomatic(false), true)
  const updates = open()
  updates.start()
  assert.equal(updater.checkForUpdates.mock.callCount(), 0)
  updates.check()
  updater.emit("update-not-available", {version:"3.0.0"})
  assert.equal(updates.state().status, "current")
  assert.equal(updater.checkForUpdates.mock.callCount(), 1)
  assert.equal(updates.setAutomatic("yes"), false)
  assert.equal(updates.setAutomatic(true), true)
  open().start()
  assert.equal(updater.checkForUpdates.mock.callCount(), 2)
  assert.deepEqual(fs.readdirSync(dir), ["updates.json"])
})

test("check and download failures surface a retry without leaking the error", async t => {
  const { open, updater } = fixture(t)
  updater.checkForUpdates = async () => { throw Error("offline") }
  const updates = open()
  updates.start()
  await new Promise(setImmediate)
  assert.equal(updates.state().status, "error")
  updater.checkForUpdates = async () => {
    updater.emit("update-available", {version:"3.1.0"})
    return { downloadPromise: Promise.reject(Error("failed")) }
  }
  updates.check()
  await new Promise(setImmediate)
  assert.deepEqual(updates.state(), { automatic:true, status:"error", version:"" })
  updater.emit("error", Error("network unavailable"))
  assert.equal(updates.state().status, "error")
})

test("corrupt preferences, write failure and development builds are safe", t => {
  const { open, dir, updater } = fixture(t)
  fs.writeFileSync(path.join(dir, "updates.json"), "{")
  open().start()
  assert.equal(updater.checkForUpdates.mock.callCount(), 0)
  const dev = createUpdates(path.join(dir, "missing"), null, assert.fail)
  assert.equal(dev.setAutomatic(false), false)
  assert.equal(dev.check().status, "unavailable")
})
