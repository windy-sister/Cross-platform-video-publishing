$PortableRoot = $PSScriptRoot
$PortableSettings = Get-Content -LiteralPath (Join-Path $PortableRoot 'settings.json') -Raw -Encoding UTF8 | ConvertFrom-Json
function Resolve-PortablePath([string]$Value) {
  if ([IO.Path]::IsPathRooted($Value)) { return $Value }
  return [IO.Path]::GetFullPath((Join-Path $PortableRoot $Value))
}
function Find-ChromeExe {
  foreach ($key in 'HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe','HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe') {
    if (Test-Path -LiteralPath $key) {
      $exe = (Get-Item -LiteralPath $key).GetValue('')
      if ($exe -and (Test-Path -LiteralPath $exe -PathType Leaf)) { return $exe }
    }
  }
  foreach ($root in @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA)) {
    if (!$root) { continue }
    $exe = Join-Path $root 'Google\Chrome\Application\chrome.exe'
    if (Test-Path -LiteralPath $exe -PathType Leaf) { return $exe }
  }
  $command = Get-Command chrome.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($command) { return $command.Source }
}
function Find-EdgeExe {
  $prefer = if ($PortableSettings.Browser) { ([string]$PortableSettings.Browser).Trim().ToLowerInvariant() } else { 'chrome' }
  if ($prefer -ne 'edge') {
    $chrome = Find-ChromeExe
    if ($chrome) { return $chrome }
  }
  foreach ($key in 'HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe','HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe') {
    if (Test-Path -LiteralPath $key) {
      $exe = (Get-Item -LiteralPath $key).GetValue('')
      if ($exe -and (Test-Path -LiteralPath $exe -PathType Leaf)) { return $exe }
    }
  }
  foreach ($root in @(${env:ProgramFiles(x86)}, $env:ProgramFiles, $env:LOCALAPPDATA)) {
    if (!$root) { continue }
    $exe = Join-Path $root 'Microsoft\Edge\Application\msedge.exe'
    if (Test-Path -LiteralPath $exe -PathType Leaf) { return $exe }
  }
  $command = Get-Command msedge.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($command) { return $command.Source }
}

function Get-PortableDashboardUrl([string]$Workspace) {
  $board = [IO.Path]::GetFullPath((Join-Path $Workspace '可视化看板'))
  $fallback = Join-Path $board '媒体工作台-单文件版.html'
  $port = [int]$PortableSettings.DashboardPort
  $url = "http://127.0.0.1:$port/"
  $identity = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($board))
  $client = New-Object Net.Sockets.TcpClient
  try { $client.Connect('127.0.0.1',$port) } catch {} 
  $busy = $client.Connected
  $client.Dispose()
  if (!$busy) {
    $node = Resolve-PortablePath $PortableSettings.Node
    # 默认只监听本机（以前是 0.0.0.0，局域网内任何人都能打开看板看到全部账号数据）。
    # 确实要局域网共享时，在 settings.json 加 "DashboardHost": "0.0.0.0"
    $hostAddr = if ($PortableSettings.DashboardHost) { [string]$PortableSettings.DashboardHost } else { '127.0.0.1' }
    Start-Process $node -ArgumentList @(('"' + (Join-Path $board 'serve.mjs') + '"'),('"' + $board + '"'),"$port",$hostAddr) -WindowStyle Hidden
    Start-Sleep -Milliseconds 500
  }
  try {
    $response = Invoke-WebRequest -UseBasicParsing -Method Head -Uri $url -TimeoutSec 2 -MaximumRedirection 0
    if ($response.Headers['X-Media-Workspace'] -eq $identity) { return $url }
  } catch {}
  return $fallback
}

