@echo off
title JARVIS OS — Full Stack (Node + Python LangGraph)
cd /d "%~dp0"

echo [JARVIS] Starting Python LangGraph backend on port 8000...
start "JARVIS-Python" /B /MIN cmd /c ".\jarvis_env\Scripts\python .\jarvis-python\main.py"

echo [JARVIS] Waiting for Python backend...
:waitloop
timeout /t 2 /nobreak >nul
netstat -an | find "LISTEN" | find ":8000" >nul 2>&1
if errorlevel 1 goto waitloop

echo [JARVIS] Python backend is ready. Starting Node server on port 3000...
start "JARVIS-Node" /B /MIN cmd /c "npx tsx server.ts"

echo [JARVIS] Waiting for Node server...
:waitloop2
timeout /t 2 /nobreak >nul
netstat -an | find "LISTEN" | find ":3000" >nul 2>&1
if errorlevel 1 goto waitloop2

echo [JARVIS] Both servers are running.
echo [JARVIS] Node server: http://localhost:3000
echo [JARVIS] Python backend: http://localhost:8000

echo Opening Chrome in app mode...
start "" chrome --app=http://localhost:3000
if errorlevel 1 (
    echo [JARVIS] Chrome not found. Opening in Edge instead...
    start microsoft-edge:http://localhost:3000
)

echo.
echo ============================================================
echo  JARVIS OS is running!
echo  - Frontend: http://localhost:3000
echo  - AI Backend: http://localhost:8000
echo  - Close this window to stop both servers.
echo ============================================================
echo.

pause
taskkill /f /fi "WindowTitle eq JARVIS-Python" >nul 2>&1
taskkill /f /fi "WindowTitle eq JARVIS-Node" >nul 2>&1
echo [JARVIS] Both servers stopped.
