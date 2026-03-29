@echo off
title Learnit Setup
echo.
echo  ============================================
echo   Learnit Setup
echo  ============================================
echo.

cd /d "%~dp0"

echo  [1/3] Installing dependencies...
call npm install
if errorlevel 1 (
  echo  [!] npm install failed. Make sure Node.js is installed.
  pause
  exit /b 1
)

echo.
echo  [2/3] Building app...
call npm run build
if errorlevel 1 (
  echo  [!] Build failed. Check the error above.
  pause
  exit /b 1
)

echo.
echo  [3/3] Creating Start Menu shortcut...
node setup.js

echo.
echo  ============================================
echo   Done! Launch Learnit from the Start Menu,
echo   or run:  npm start
echo  ============================================
echo.
pause
