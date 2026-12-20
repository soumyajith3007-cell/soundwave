@echo off
cd /d "%~dp0"
if not exist "engine-bin\Soundwave.Engine.exe" goto setup
if not exist "dist\index.html" goto setup
if not exist "node_modules\electron\dist\electron.exe" (
  npm.cmd start
  exit /b
)
start "" "node_modules\electron\dist\electron.exe" .
exit /b

:setup
echo Soundwave needs to be built first. Run npm install and npm run build.
pause
