const path = require("node:path")
const { randomUUID } = require("node:crypto")
const { readFile, rename, stat, unlink, writeFile } = require("node:fs/promises")

// The loopback origin changes on every launch. Keep this small UI snapshot with
// its journal instead of in Chromium's origin-scoped storage.
const limit = 1024 * 1024

function openSession(directory) {
  const file = path.join(directory, "desktop-session.json")
  let pending = Promise.resolve()

  async function read() {
    await pending
    try {
      if ((await stat(file)).size > limit) return
      const data = JSON.parse(await readFile(file, "utf8"))
      if (data?.version === 1) return data
    } catch (error) {
      // A missing or damaged session must never prevent opening the journal.
      if (error.code !== "ENOENT") console.warn("标签页会话读取失败", error.code || error.name)
    }
  }

  async function replace(text) {
    if (typeof text !== "string" || Buffer.byteLength(text) > limit) return false
    const data = JSON.parse(text)
    if (data?.version !== 1 || !Array.isArray(data.tabs) || !data.tabs.length) return false
    const temp = file + "." + randomUUID() + ".tmp"
    try {
      await writeFile(temp, text, { flag: "wx", flush: true })
      await rename(temp, file)
      return true
    } catch (error) {
      if (error.code !== "EEXIST") await unlink(temp).catch(() => {})
      throw error
    }
  }

  // Keep the last complete snapshot until its successor is durable. Rapid
  // changes must commit in order, including the final one before quitting.
  function write(text) {
    pending = pending.then(() => replace(text)).catch(() => false)
    return pending
  }
  return { read, write }
}

module.exports = { openSession }
