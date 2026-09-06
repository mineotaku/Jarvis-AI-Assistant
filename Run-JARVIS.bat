@echo off
title JARVIS OS Launcher
echo ===================================================
echo   [SYSTEM] BOOTING JARVIS VIRTUAL OS SYNAPSES...
echo ===================================================

:: Ensure we are in the correct directory
cd /d "%~dp0"

:: Start the local Node server in the background
echo [CORE] Provisioning local server pipelines...
start /b npm run dev >nul 2>&1

:: Wait for port 3000 to be active and ready
echo [CORE] Establishing secure local bridge...
:wait_loop
curl -s http://localhost:3000/api/config >nul
if %errorlevel% neq 0 (
    timeout /t 1 /nobreak >nul
    goto wait_loop
)

echo [CORE] Local sync complete.
echo [CORE] Activating standalone desktop application frame...

:: Try launching in Chrome Standalone App Mode first, fallback to MS Edge Standalone App Mode
start "" "chrome.exe" --app=http://localhost:3000 2>nul
if %errorlevel% neq 0 (
    start "" "msedge.exe" --app=http://localhost:3000 2>nul
)

echo [CORE] Execution loops transferred to standalone frame.
exit
