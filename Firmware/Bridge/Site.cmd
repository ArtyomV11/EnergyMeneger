@echo off
setlocal
chcp 65001 >nul
set "folder=%~dp0"
if not exist "%folder%site.mjs" set "folder=C:\Users\Artem\source\repos\EnergyMeneger\Firmware\Bridge\"
if not exist "%folder%site.mjs" (
  echo Missing file: "%folder%site.mjs"
  pause
  exit /b 1
)
if /i "%~1"=="--check" (
  node --check "%folder%site.mjs"
  exit /b
)
node --use-system-ca "%folder%site.mjs"
pause
