$ErrorActionPreference = "Stop"
Push-Location $PSScriptRoot
try {
    $python = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
    if (!(Test-Path -LiteralPath $python)) {
        python -m venv .venv
        if ($LASTEXITCODE) { throw "Unable to create the build environment." }
    }
    & $python -m pip install -r requirements.txt
    if ($LASTEXITCODE) { throw "Dependency installation failed." }
    & $python -m PyInstaller --noconfirm TradingLab.spec
    if ($LASTEXITCODE) { throw "Desktop build failed." }
    $version = (Get-Content -Raw -LiteralPath "VERSION").Trim()
    tar.exe -a -cf "dist/TradingLab-v$version-Windows-x64.zip" -C dist TradingLab
    if ($LASTEXITCODE) { throw "ZIP creation failed." }

    $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut(
        (Join-Path $PSScriptRoot "Trading Lab.lnk"))
    $shortcut.TargetPath = Join-Path $PSScriptRoot "dist\TradingLab\TradingLab.exe"
    $shortcut.IconLocation = $shortcut.TargetPath + ",0"
    $shortcut.Description = "Trading Lab v$version"
    $shortcut.Arguments = '--data-dir "' + (Join-Path $PSScriptRoot "data") + '"'
    $shortcut.WorkingDirectory = $PSScriptRoot
    $shortcut.Save()
} finally {
    Pop-Location
}
