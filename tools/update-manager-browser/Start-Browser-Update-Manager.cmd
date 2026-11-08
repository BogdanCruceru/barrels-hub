@echo off
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js nu este disponibil in PATH. Lansarea a fost oprita.
  pause
  exit /b 1
)
node "%~dp0launcher.cjs"
if errorlevel 1 pause
