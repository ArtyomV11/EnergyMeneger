@echo off
setlocal
chcp 65001 >nul
set "folder=%~dp0"
if not exist "%folder%bridge.mjs" set "folder=C:\Users\Artem\source\repos\EnergyMeneger\Firmware\Bridge\"
if not exist "%folder%bridge.mjs" (
  echo Missing file: "%folder%bridge.mjs"
  pause
  exit /b 1
)
if /i "%~1"=="--check" (
  node --check "%folder%bridge.mjs"
  exit /b
)
node --use-system-ca "%folder%bridge.mjs"
pause
