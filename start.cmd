@echo off
setlocal
cd /d "%~dp0"

if not exist "dist\index.html" (
  echo Building qr-vault...
  call npm run build
  if errorlevel 1 (
    echo Build failed.
    pause
    exit /b 1
  )
)

if not exist ".host\host.pid" goto start_server
set "HOSTPID="
set /p HOSTPID=<".host\host.pid"
if not defined HOSTPID goto start_server
tasklist /FI "PID eq %HOSTPID%" 2>nul | findstr /C:"%HOSTPID%" >nul
if errorlevel 1 goto start_server

echo qr-vault is already running ^(PID %HOSTPID%^).
echo Opening http://localhost:47814/
start "" "http://localhost:47814/"
exit /b 0

:start_server

title qr-vault server
echo.
echo qr-vault is starting.
echo Press Ctrl+C to stop gracefully and free ports 47813 and 47814.
echo.
start "" powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process 'http://localhost:47814/'"
node server\host.mjs

echo.
echo Server stopped. Ports are free.
pause
