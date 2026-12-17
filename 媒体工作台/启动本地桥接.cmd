@echo off
title Media Workbench Local Bridge (127.0.0.1:8796)
chcp 65001 >nul
cd /d "%~dp0"
"%~dp0runtime\node\node.exe" "%~dp0local-bridge.mjs"
pause
