# Install Delta.exe for the current Windows user (Start Menu + Desktop shortcuts)
$ErrorActionPreference = "Stop"

$sourceExe = Join-Path $PSScriptRoot "dist\Delta.exe"
if (-not (Test-Path $sourceExe)) {
    throw "dist\Delta.exe not found. Run .\build_desktop.ps1 first."
}

$installDir = Join-Path $env:LOCALAPPDATA "Programs\Delta"
New-Item -ItemType Directory -Force -Path $installDir | Out-Null

$targetExe = Join-Path $installDir "Delta.exe"
Copy-Item -Force -Path $sourceExe -Destination $targetExe

$shell = New-Object -ComObject WScript.Shell

$startMenuDir = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs"
$startShortcut = $shell.CreateShortcut((Join-Path $startMenuDir "Delta.lnk"))
$startShortcut.TargetPath = $targetExe
$startShortcut.WorkingDirectory = $installDir
$startShortcut.Description = "Delta — Daily Progress Tracker"
$startShortcut.IconLocation = "$targetExe,0"
$startShortcut.Save()

$desktopDir = [Environment]::GetFolderPath("Desktop")
$desktopShortcut = $shell.CreateShortcut((Join-Path $desktopDir "Delta.lnk"))
$desktopShortcut.TargetPath = $targetExe
$desktopShortcut.WorkingDirectory = $installDir
$desktopShortcut.Description = "Delta — Daily Progress Tracker"
$desktopShortcut.IconLocation = "$targetExe,0"
$desktopShortcut.Save()

# Refresh Windows shell icon cache so Desktop/Taskbar show the latest logo immediately
try {
    Start-Process -FilePath "ie4uinit.exe" -ArgumentList "-show" -NoNewWindow -ErrorAction SilentlyContinue
} catch {}

Write-Host "Installed Delta to: $targetExe" -ForegroundColor Green
Write-Host "Shortcuts created in Start Menu and Desktop."
Write-Host "Your data file will be stored at: $(Join-Path $installDir 'delta_data.json')"
