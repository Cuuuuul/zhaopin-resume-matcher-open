@echo off
chcp 65001 >nul
echo.
echo ============================================
echo   Zhaopin Matcher - install helper
echo ============================================
echo.
echo 1. Edge extensions page will open.
echo 2. Turn on "Developer mode".
echo 3. Click "Load unpacked".
echo 4. Choose this folder:
echo    %~dp0智联简历匹配助手
echo.
start msedge "edge://extensions/"
start "" "%~dp0智联简历匹配助手"
echo If Edge does not open, paste this into the address bar:
echo   edge://extensions/
echo.
pause
