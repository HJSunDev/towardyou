@echo off
cd /d "%~dp0"
if not exist node_modules\node-win-x64\bin\node.exe (
  echo Please run npm ci in this folder first.
  pause
  exit /b 1
)
node_modules\node-win-x64\bin\node.exe host\main.ts --open %*
if errorlevel 1 pause
