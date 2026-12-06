$ErrorActionPreference = "Stop"
Push-Location $PSScriptRoot
try {
    $python = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
    if (!(Test-Path -LiteralPath $python)) {
        python -m venv .venv
        if ($LASTEXITCODE) { throw "Unable to create the build environment." }
    }
    & $python -m pip install -r requirements-desktop.txt
    if ($LASTEXITCODE) { throw "Dependency installation failed." }
    & $python -m PyInstaller --noconfirm TradingLab.spec
    if ($LASTEXITCODE) { throw "Desktop build failed." }
    tar.exe -a -cf dist/TradingLab-Windows-x64.zip -C dist TradingLab
    if ($LASTEXITCODE) { throw "ZIP creation failed." }

    $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut(
        (Join-Path $PSScriptRoot "Trading Lab.lnk"))
    $shortcut.TargetPath = Join-Path $PSScriptRoot "dist\TradingLab\TradingLab.exe"
    $shortcut.IconLocation = (Join-Path $PSScriptRoot "components\trading-lab.ico") + ",0"
    $shortcut.Arguments = '--data-dir "' + (Join-Path $PSScriptRoot "data") + '"'
    $shortcut.WorkingDirectory = $PSScriptRoot
    $shortcut.Save()
} finally {
    Pop-Location
}
