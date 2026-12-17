@echo off
chcp 65001 >nul
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([IO.Path]::Combine([Environment]::GetFolderPath('Startup'),'MediaWorkbenchBridge.lnk')); $s.TargetPath='wscript.exe'; $s.Arguments='\"%~dp0后台启动本地桥接.vbs\"'; $s.WorkingDirectory='%~dp0'; $s.Save(); Write-Host '已加入 Windows 开机后台静默自启（无黑框）'"
wscript.exe "%~dp0后台启动本地桥接.vbs"
echo 已在后台静默启动本地桥接（无窗口）。现在可以直接关闭本窗口。
pause
