@echo off
rem Builds and starts T3 Annotate (tray app). Double-click this, then press Ctrl+Alt+A in any game or app.
cd /d "%~dp0"
if not exist node_modules\electron\dist\electron.exe call npm install
call npx electron-vite build >nul || (echo Build failed & pause & exit /b 1)
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
