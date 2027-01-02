// One disposable directory per run. Never remove an explicitly provided path.
const fs = require("node:fs")
const path = require("node:path")
const { spawnSync } = require("node:child_process")
const suites = ["contracts", "optimizer", "research", "wallet", "entry", "ui"]
const [mode, ...names] = process.argv.slice(2)
if (mode !== undefined && (mode !== "--web" || names.some(name => !suites.includes(name)))) {
  console.error("npm run verify [-- --web [" + suites.join(" ") + "]]")
  process.exit(1)
}
const web = mode === "--web" ? new Set(names.length ? names : suites) : []
const root = path.resolve(__dirname, "..")
const python = path.join(root, ".venv", "Scripts", "python.exe")
const parent = path.resolve(process.env.TL_TEMP_DIR || path.join(root, "..", "TradingLab-Temp"))
fs.mkdirSync(parent, { recursive: true })
const temp = fs.mkdtempSync(path.join(parent, "verify-"))
const env = { ...process.env, TEMP:temp, TMP:temp, TMPDIR:temp,
  PYTHONDONTWRITEBYTECODE:"1", NO_PROXY:"localhost,127.0.0.1" }
for (const name of ["TL_SHOTS", "SAVE_SHOTS", "TRADINGLAB_PREVIEW", "TL_LIVE"]) delete env[name]

function run(label, command, ...args) {
  const result = spawnSync(command, args, { cwd:root, env, encoding:"utf8", windowsHide:true, timeout:240000 })
  const output = (result.stdout || "") + (result.stderr || "")
  if (result.status !== 0) {
    console.error(output)
    throw result.error || Error(label+" failed")
  }
  const count = /# tests (\d+)|Ran (\d+) tests/.exec(output)
  console.log("✓", label, count ? (count[1] || count[2])+" tests" : "")
}

try {
  run("Node", process.execPath, "--test", "tests/*.test.js")
  run("Python", python, "-B", "-m", "unittest", "discover", "-s", "tests")
  for (const name of web)
    run("Edge / "+name, python, "-B", "tests/"+name+"_fixture.py")
} finally {
  if (path.dirname(temp) === parent && path.basename(temp).startsWith("verify-") && !fs.lstatSync(temp).isSymbolicLink())
    fs.rmSync(temp, {recursive:true, force:true, maxRetries:5})
}
