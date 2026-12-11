@echo off
setlocal
cd /d "%~dp0"

if not exist "dist\index.html" (
  echo Сборка приложения...
  call npm run build
  if errorlevel 1 (
    echo Сборка не удалась.
    pause
    exit /b 1
  )
)

start "" powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process 'http://localhost:47814/'"
node server\host.mjs
