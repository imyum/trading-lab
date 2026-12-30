const { spawn } = require("node:child_process")
const { createInterface } = require("node:readline")
const path = require("node:path")
const { existsSync, readFileSync, statSync } = require("node:fs")

// Shortcuts created by Windows and a restart after an update may omit our CLI flags.
// A pinned journal must exist. Never replace a disconnected drive with an empty account.
function journalPath(argv, env, installed) {
  const index = argv.indexOf("--data-dir")
  if (index >= 0) {
    const folder = argv[index + 1]
    if (!folder || folder.startsWith("--")) throw new Error("缺少档案目录。")
    return folder
  }
  if (env.TRADING_LAB_DATA_DIR) return env.TRADING_LAB_DATA_DIR
  if (!installed || !env.LOCALAPPDATA) return
  const config = path.join(env.LOCALAPPDATA, "TradingLab", "journal.json")
  if (!existsSync(config)) return
  let folder
  try {
    folder = JSON.parse(readFileSync(config, "utf8").replace(/^\uFEFF/, "")).dataDir
  } catch {
    throw new Error("无法读取本机档案配置，请检查 " + config)
  }
  if (typeof folder !== "string" || !path.isAbsolute(folder) ||
      !statSync(path.join(folder, "trades.csv"), { throwIfNoEntry: false })?.isFile())
    throw new Error("找不到指定档案中的 trades.csv，请检查磁盘和 " + config)
  return folder
}

function startService(packaged, dataDir) {
  const root = path.resolve(__dirname, "..")
  const binary = packaged
    ? path.join(process.resourcesPath, "service", "TradingLabService.exe")
    : path.join(root, ".venv", "Scripts", "python.exe")
  const args = packaged ? [] : ["-B", path.join(root, "service.py")]
  if (dataDir) args.push("--data-dir", path.resolve(dataDir))
  const env = { ...process.env }
  delete env.TRADING_LAB_GITHUB_TOKEN
  const child = spawn(binary, args, { stdio: "pipe", windowsHide: true, env })
  const exited = new Promise(resolve => child.once("close", resolve))
  const lines = createInterface({ input: child.stdout })
  child.stderr.on("data", chunk => console.error(String(chunk)))
  child.stdin.on("error", () => {}) // The other end can close first on a startup error.
  const ready = new Promise((resolve, reject) => {
    child.once("error", reject)
    const timer = setTimeout(() => reject(new Error("本地服务启动超时。")), 30000)
    lines.once("close", () => {
      clearTimeout(timer)
      reject(new Error("本地服务提前退出，请检查安装文件。"))
    })
    lines.once("line", line => {
      clearTimeout(timer)
      try {
        const info = JSON.parse(line)
        if (info.error) throw new Error(info.error)
        if (!/^http:\/\/127\.0\.0\.1:\d+\/[\w-]+\/$/.test(info.url)) throw new Error("本地服务地址异常。")
        resolve(info)
      } catch (error) { reject(error) }
    })
  })
  return {
    ready, exited,
    stop() {
      if (!child.stdin.writableEnded) child.stdin.end()
      return exited
    }
  }
}
module.exports = { startService, journalPath }
