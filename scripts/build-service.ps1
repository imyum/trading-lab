$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$python = Join-Path $root ".venv\Scripts\python.exe"
$build = Join-Path $root "build"
$work = Join-Path $build "pyinstaller"
$studio = Join-Path $root "studio"

if (!(Test-Path -LiteralPath $python -PathType Leaf)) {
    throw "Create .venv and install requirements.txt before building the service."
}

# Only ship the front-end source tree, never a journal or a local cache.
foreach ($asset in Get-ChildItem -LiteralPath $studio -Force) {
    if ($asset.PSIsContainer -or $asset.LinkType -or $asset.Extension -notin ".html", ".js", ".css", ".ico", ".svg", ".txt") {
        throw "Unexpected studio asset: $($asset.Name)"
    }
}

# PyInstaller names the onedir folder after its executable. Keep stdout and
# stdin available to Electron, which starts the process with windowsHide.
& $python -m PyInstaller --log-level WARN --noconfirm --onedir --console --noupx --name service `
    --specpath $work --workpath $work --distpath $build `
    --add-data "$root\VERSION;." --add-data "$studio;studio" `
    --icon "$studio\trading-lab.ico" "$root\service.py"
if ($LASTEXITCODE) { throw "Trading Lab service build failed." }
Rename-Item -LiteralPath (Join-Path $build "service\service.exe") -NewName "TradingLabService.exe"

# Include the licenses of the runtime, image libraries and application bootloader.
& $python -B (Join-Path $PSScriptRoot "service-licenses.py") (Join-Path $build "service\licenses")
if ($LASTEXITCODE) { throw "Missing service license." }
