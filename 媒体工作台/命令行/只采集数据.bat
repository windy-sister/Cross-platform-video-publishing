@echo off
setlocal
cd /d "%~dp0"
set "ACCOUNTS=%~1"
set "BATCH=%~2"
if "%ACCOUNTS%"=="" set /p "ACCOUNTS=请输入要采集的视频号昵称（多个用英文逗号分隔）: "
if "%ACCOUNTS%"=="" (
  if "%BATCH%"=="" set /p "BATCH=或输入素材批次目录（按目录里的账号自动采集）: "
)

echo.
echo ============================================================
echo   媒体工作台 - 只采集视频数据（不发布，命令行）
echo   账号: %ACCOUNTS%
echo   批次目录: %BATCH%
echo ============================================================
echo.

if not "%ACCOUNTS%"=="" (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\auto-publish.ps1" -CollectOnly -Accounts "%ACCOUNTS%"
) else (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\auto-publish.ps1" -CollectOnly -BatchRoot "%BATCH%"
)
set "CODE=%ERRORLEVEL%"
echo.
echo 退出码: %CODE%
echo 日志目录: %~dp0..\logs

pause
