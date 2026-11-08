@echo off
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js nu este disponibil in PATH.
  pause
  exit /b 1
)
node "%~dp0launcher-pin.cjs"
if errorlevel 1 pause
