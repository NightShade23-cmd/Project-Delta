# Rebuild standalone Windows executable dist\Delta.exe
$ErrorActionPreference = "Stop"

$venvPython = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
if (-not (Test-Path $venvPython)) {
    throw "Virtual environment not found at .venv. Create it and install pyinstaller + pywebview first."
}

& $venvPython -m PyInstaller `
    --noconfirm `
    --clean `
    --onefile `
    --windowed `
    --name "Delta" `
    --icon (Join-Path $PSScriptRoot "static\icons\delta.ico") `
    --add-data ((Join-Path $PSScriptRoot "static") + ";static") `
    (Join-Path $PSScriptRoot "desktop_app.py")

Write-Host "Built: $(Join-Path $PSScriptRoot 'dist\Delta.exe')" -ForegroundColor Green
