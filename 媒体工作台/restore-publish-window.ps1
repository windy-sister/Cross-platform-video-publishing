param(
  [Parameter(Mandatory)][ValidateRange(1,65535)][int]$Port,
  [Parameter(Mandatory)][string]$ProfileDir
)
$ErrorActionPreference = 'Stop'
# Match the same local debugging endpoint, browser profile and interactive session.
$portFile = Join-Path $ProfileDir 'DevToolsActivePort'
if ((Get-Content -LiteralPath $portFile -TotalCount 1) -ne "$Port") { throw 'Profile port changed' }
$owners = @(Get-NetTCPConnection -State Listen -LocalAddress 127.0.0.1 -LocalPort $Port)
if ($owners.Count -ne 1) { throw 'Ambiguous browser port' }
$ownerId = $owners[0].OwningProcess
$browser = Get-Process -Id $ownerId
if ($browser.ProcessName -notin 'chrome','msedge' -or $browser.SessionId -ne (Get-Process -Id $PID).SessionId) {
  throw 'Unexpected browser session'
}
$command = (Get-CimInstance Win32_Process -Filter "ProcessId=$ownerId").CommandLine
if ($command -notmatch '(?:^|\s)(?:"--user-data-dir=([^"]+)"|--user-data-dir="([^"]+)"|--user-data-dir=(\S+))') { throw 'Missing browser profile' }
$dir = $Matches[1] + $Matches[2] + $Matches[3]
if ([IO.Path]::GetFullPath($dir) -ne [IO.Path]::GetFullPath($ProfileDir)) { throw 'Browser profile changed' }

Add-Type -Namespace PublishWindow -Name Native -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr h, out uint pid);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsIconic(System.IntPtr h);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool ShowWindowAsync(System.IntPtr h, int cmd);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetWindowPos(System.IntPtr h, System.IntPtr after, int x, int y, int cx, int cy, uint flags);
'@
$browser.Refresh()
$h = $browser.MainWindowHandle
[uint32]$windowOwner = 0
if ($h -eq [IntPtr]::Zero -or -not [PublishWindow.Native]::GetWindowThreadProcessId($h,[ref]$windowOwner) -or $windowOwner -ne $ownerId) {
  throw 'Missing browser window'
}
if ([PublishWindow.Native]::IsIconic($h)) {
  [void][PublishWindow.Native]::ShowWindowAsync($h,9)
  for ($i=0; $i -lt 20 -and [PublishWindow.Native]::IsIconic($h); $i++) { Start-Sleep -Milliseconds 100 }
}
# Raise this window once, without resizing it, pinning it or sending any keystrokes.
if (-not [PublishWindow.Native]::SetWindowPos($h,[IntPtr]::Zero,0,0,0,0,0x53)) { throw 'Cannot raise window' }
