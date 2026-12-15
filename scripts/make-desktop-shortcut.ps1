$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $root 'src-tauri\target\release\qr-vault.exe'

if (-not (Test-Path $exe)) {
  Write-Host 'qr-vault.exe not found. Run: npm run desktop:build'
  exit 1
}

$desktop = [Environment]::GetFolderPath('Desktop')
$link = Join-Path $desktop 'qr-vault desktop.lnk'
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($link)
$shortcut.TargetPath = $exe
$shortcut.WorkingDirectory = Split-Path $exe
$shortcut.IconLocation = "$exe,0"
$shortcut.Description = 'qr-vault desktop (Tauri + Rust)'
$shortcut.Save()

Write-Host "Shortcut created: $link"
