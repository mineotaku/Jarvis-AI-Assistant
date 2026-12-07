@echo off
setlocal
cd /d "%~dp0"
if not exist "jarvis_env\Scripts\python.exe" (
  echo Missing Python environment. Follow the setup steps in README.md.
  exit /b 1
)
if not exist "node_modules\tsx" (
  echo Missing JavaScript dependencies. Run npm ci first.
  exit /b 1
)
set "PATH=%CD%\jarvis_env\Scripts;%PATH%"
call npm run dev:full
