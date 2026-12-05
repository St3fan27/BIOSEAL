@echo off
rem Dublu-click: porneste serverul local si deschide aplicatia in browser,
rem incepand cu demo-ul bancar DB Vault (atestarea bio-fizica Consciousness).
rem Lasa fereastra deschisa cat folosesti aplicatia; inchiderea ei opreste serverul.
chcp 65001 >nul
title Consciousness - Atestare bio-fizica
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js nu este instalat. Descarca-l de pe https://nodejs.org si incearca din nou.
  pause
  exit /b 1
)
node start.mjs --page bank.html %*
if errorlevel 1 pause
