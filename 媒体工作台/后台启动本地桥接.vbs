Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(WScript.ScriptFullName)
nodeExe = root & "\runtime\node\node.exe"
scriptPath = root & "\local-bridge.mjs"
shell.CurrentDirectory = root
' 0 = 完全后台隐藏运行，无黑框、无任务栏窗口；False = 不阻塞退出
shell.Run """" & nodeExe & """ """ & scriptPath & """", 0, False
