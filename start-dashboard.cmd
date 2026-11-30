@echo off
rem Project Tracker launcher: installs dependencies and builds the UI on first run,
rem then starts the local server (http://localhost:4310) and opens it in the browser.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 20 or newer is required: https://nodejs.org & pause & exit /b 1)
if not exist node_modules (
  echo Installing dependencies...
  call npm install --no-audit --no-fund || (pause & exit /b 1)
)
if not exist dist\index.html (
  echo Building the dashboard UI...
  call npm run build || (pause & exit /b 1)
)
start "" http://localhost:4310
call npm start
