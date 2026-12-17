@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File "%~dp0tools\migrate-data.ps1"
pause
