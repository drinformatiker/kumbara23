@echo off
rem Startet QutiyaXeri unabhaengig von Claude. Der Server laeuft, bis dieses Fenster geschlossen wird.
cd /d "%~dp0"
title QutiyaXeri Server (dieses Fenster offen lassen, zum Beenden schliessen)

curl.exe -s -o nul -m 5 http://localhost:3100/api/health
if not errorlevel 1 (
  echo QutiyaXeri laeuft bereits.
  start "" http://localhost:3100
  exit /b 0
)

if not exist node_modules (
  echo Installiere Abhaengigkeiten ...
  call npm install
)

rem Browser oeffnen, sobald der Server antwortet
start "" /b cmd /q /c "for /l %%i in (1,1,20) do (curl.exe -s -o nul -m 2 http://localhost:3100/api/health && (start "" http://localhost:3100 & exit) || timeout /t 1 /nobreak >nul)"

call npm start
echo.
echo Der Server wurde beendet.
pause
