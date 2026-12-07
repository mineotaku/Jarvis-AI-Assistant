@echo off
setlocal
set "JARVIS_USER_DIR=%APPDATA%\jarvis-virtual-os"
py -3.12 -m venv "%JARVIS_USER_DIR%\jarvis_env" || exit /b 1
"%JARVIS_USER_DIR%\jarvis_env\Scripts\python.exe" -m pip install -r "%~dp0jarvis-python\requirements.txt" || exit /b 1
echo Python service installed. Restart Jarvis.
