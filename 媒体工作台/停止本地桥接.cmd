@echo off
chcp 65001 >nul
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*local-bridge.mjs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; Write-Host ('已停止后台桥接 PID=' + $_.ProcessId) }"
echo 完成。如需取消开机自启，删除 Startup 目录中的 MediaWorkbenchBridge.lnk 即可。
pause
