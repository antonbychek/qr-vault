$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$tokenPath = Join-Path $root '.host\shutdown.token'
$pidPath = Join-Path $root '.host\host.pid'

function Get-ListeningPorts {
  $connections = Get-NetTCPConnection -LocalPort 47813, 47814 -State Listen -ErrorAction SilentlyContinue
  if ($null -eq $connections) { return @() }
  return @($connections)
}

if (-not (Test-Path $tokenPath)) {
  Write-Host 'qr-vault: server is not running (no shutdown.token).'
  $listening = Get-ListeningPorts
  if ($listening.Count -eq 0) { Write-Host 'Ports 47813 and 47814 are free.' }
  exit 0
}

$token = (Get-Content $tokenPath -Raw).Trim()
try {
  Invoke-RestMethod -Method Post `
    -Uri 'http://127.0.0.1:47814/api/shutdown' `
    -Headers @{ 'x-shutdown-token' = $token } `
    -TimeoutSec 5 | Out-Null
  Write-Host 'qr-vault: graceful shutdown requested...'
} catch {
  Write-Host "qr-vault: server did not answer ($($_.Exception.Message)). Waiting for ports..."
}

for ($attempt = 0; $attempt -lt 20; $attempt++) {
  Start-Sleep -Milliseconds 500
  $listening = Get-ListeningPorts
  if ($listening.Count -eq 0) {
    Write-Host 'qr-vault: HTTP 47814 and HTTPS 47813 are closed. Ports are free.'
    if (Test-Path $pidPath) { Remove-Item $pidPath -Force -ErrorAction SilentlyContinue }
    if (Test-Path $tokenPath) { Remove-Item $tokenPath -Force -ErrorAction SilentlyContinue }
    exit 0
  }
}

$listening = Get-ListeningPorts
if ($listening.Count -gt 0) {
  Write-Host 'qr-vault: ports are still in use:'
  $listening | Select-Object LocalAddress, LocalPort, OwningProcess | Format-Table -AutoSize
  exit 1
}

Write-Host 'qr-vault: ports are free.'
exit 0
