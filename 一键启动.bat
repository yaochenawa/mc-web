@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Web Minecraft - close this window to stop everything

echo.
echo   [1/2] starting local server ...
echo.

set "PSEXE=powershell"
where pwsh >nul 2>nul && set "PSEXE=pwsh"

"%PSEXE%" -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" -Port 8080

echo.
echo   [stopped] all processes killed. press any key to close.
pause >nul
