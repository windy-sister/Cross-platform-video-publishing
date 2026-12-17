@echo off
setlocal
cd /d "%~dp0"
set "BATCH=%~1"
if "%BATCH%"=="" set /p "BATCH=请输入素材批次目录（例如 E:\发布视频\2026-11-17批次）: "
if "%BATCH%"=="" goto :end

echo.
echo ============================================================
echo   媒体工作台 - 自动发布视频 + 采集视频数据（命令行）
echo   批次目录: %BATCH%
echo   流程: 快捷登录-选账号-逐条发表-采集数据-重建看板
echo   每个账号第一条直接发表，后续条勾选定时发表（默认时间）
echo ============================================================
echo.

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\auto-publish.ps1" -BatchRoot "%BATCH%" %2 %3 %4 %5 %6 %7 %8 %9
set "CODE=%ERRORLEVEL%"
echo.
echo 退出码: %CODE%   （0=成功, 1=预检失败, 2=发表失败, 3=登录/选号失败）
echo 日志目录: %~dp0..\logs

:end
pause
