@echo off
setlocal
set "PANEL_DIR=%~dp0.panel"
set "PANEL_SERVER=%PANEL_DIR%\server.py"
where pyw.exe >nul 2>nul
if not errorlevel 1 (
  start "" /b pyw.exe -3 "%PANEL_SERVER%" --open
  exit /b
)
if exist "%ProgramFiles%\Python312\pythonw.exe" (
  start "" /b "%ProgramFiles%\Python312\pythonw.exe" "%PANEL_SERVER%" --open
  exit /b
)
if exist "%LOCALAPPDATA%\Programs\Python\Python314\pythonw.exe" (
  start "" /b "%LOCALAPPDATA%\Programs\Python\Python314\pythonw.exe" "%PANEL_SERVER%" --open
  exit /b
)
where pythonw.exe >nul 2>nul
if not errorlevel 1 (
  start "" /b pythonw.exe "%PANEL_SERVER%" --open
  exit /b
)
echo Python 3.11 or later is required to run the local panel.
pause
