@echo off
setlocal
cd /d "%~dp0"

powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"
if not errorlevel 1 (
  echo qr-vault dev is already running on http://localhost:5173
  start "" "http://localhost:5173"
  exit /b 0
)

title qr-vault dev
echo.
echo qr-vault dev server
echo Address: http://localhost:5173
echo Press Ctrl+C to stop. This window stays open until then.
echo.
call npm run dev

echo.
echo Dev server stopped.
pause
