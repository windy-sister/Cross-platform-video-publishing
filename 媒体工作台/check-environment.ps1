param([switch]$Quiet, [switch]$PassThru)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'portable-settings.ps1')
$report = New-Object Collections.Generic.List[string]
$failures = New-Object Collections.Generic.List[string]
function Record([string]$Text) { $report.Add($Text); if (-not $Quiet) { Write-Host $Text } }
Record ('环境检查：' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
Record ('安装目录：' + $PSScriptRoot)
if (-not [Environment]::Is64BitOperatingSystem) { $failures.Add('需要 64 位 Windows') }
foreach ($key in @('Node','Ffprobe')) {
  $p = Resolve-PortablePath $PortableSettings.$key
  if (-not (Test-Path -LiteralPath $p)) { $failures.Add("缺少 $key：$p") }
}
if ($failures.Count -eq 0) {
  $node = Resolve-PortablePath $PortableSettings.Node
  $ffprobe = Resolve-PortablePath $PortableSettings.Ffprobe
  $v = & $node (Join-Path $PSScriptRoot 'runtime-check.mjs') 2>&1
  if ($LASTEXITCODE -ne 0) { $failures.Add('Node 启动失败或缺少 fetch/WebSocket') } else { Record ('Node OK：' + $v) }
  $v = & $ffprobe -version 2>&1
  if ($LASTEXITCODE -ne 0) { $failures.Add('ffprobe 启动失败') } else { Record ('ffprobe OK：' + $v[0]) }
}
$edge = Find-EdgeExe
if (-not $edge) { $failures.Add('未找到 Edge，请先安装 Microsoft Edge') } else { Record 'Edge OK' }
$configuredWorkspace = Resolve-PortablePath $PortableSettings.Workspace
$configuredTools = Join-Path (Resolve-PortablePath $PortableSettings.SkillRoot) 'tools\sph'
foreach ($f in @('tools\sph\select-account.mjs','tools\sph\logout-flow.mjs','tools\sph\trigger-quick-port.mjs','workspace\视频号复盘\build-data.mjs','workspace\可视化看板\index.html')) {
  $required = if ($f.StartsWith('workspace\')) { Join-Path $configuredWorkspace $f.Substring(10) } else { Join-Path $configuredTools (Split-Path $f -Leaf) }
  if (-not (Test-Path -LiteralPath $required)) { $failures.Add("缺少文件：$f，请完整解压") }
}
$logDir = Join-Path $PSScriptRoot 'logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
if (Get-Process Weixin,WeChat -ErrorAction SilentlyContinue) {
  # 只检查“进程在跑”会让人误以为可以登录；这里把快捷登录端口和“微信是否已登录”一起查出来
  $openPorts = @()
  foreach ($port in @(14013, 13015, 13013, 13014, 14014, 14015, 14016)) {
    $client = New-Object Net.Sockets.TcpClient
    try {
      $pending = $client.BeginConnect('127.0.0.1', $port, $null, $null)
      if ($pending.AsyncWaitHandle.WaitOne(200)) { $client.EndConnect($pending); $openPorts += $port }
    } catch {} finally { $client.Dispose() }
  }
  if ($openPorts.Count -gt 0) { Record ('微信快捷登录端口在监听：' + ($openPorts -join ',') + '（登录页按此探测快捷登录入口）') }
  else { Record '提示：未发现微信快捷登录端口，登录页可能只能扫码，请重启电脑版微信。' }

  $mainFound = $false; $loginFound = $false; $bigFound = $false; $iconicFound = $false
  try {
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes -ErrorAction Stop
    $desktop = [Windows.Automation.AutomationElement]::RootElement
    foreach ($w in $desktop.FindAll([Windows.Automation.TreeScope]::Children, [Windows.Automation.Condition]::TrueCondition)) {
      try { $proc = Get-Process -Id $w.Current.ProcessId -ErrorAction Stop } catch { continue }
      if ($proc.ProcessName -notin @('Weixin','WeChat')) { continue }
      $cls = $w.Current.ClassName
      if ($cls -like '*Login*') { $loginFound = $true; continue }
      $rect = $w.Current.BoundingRectangle
      # 最小化/托盘时 UIA 的 BoundingRectangle 是 -∞ 或 NaN，
      # 这种窗口依然算“主窗口存在”，只是需要被恢复，不能报成未登录。
      $isIconic = [double]::IsNaN($rect.Width) -or [double]::IsInfinity($rect.Width) -or $rect.Width -le 0
      if ($cls -like '*MainWindow*') {
        $mainFound = $true
        if ($isIconic) { $iconicFound = $true }
        break
      }
      if ($isIconic) { $bigFound = $true; $iconicFound = $true; break }
      # 微信 4.x 主窗口也可能是 Qt 窗口（类名 Qt51514QWindowIcon），用尺寸兜底
      if ($rect.Width -ge 700 -and $rect.Height -ge 500) { $bigFound = $true; break }
    }
  } catch {}
  if (($mainFound -or $bigFound) -and $iconicFound) {
    Record '提示：微信已登录，但主窗口处于最小化/托盘状态。登录前请把微信窗口恢复出来，最小化时可能不弹授权确认窗。'
  }
  elseif ($mainFound -or $bigFound) {
    Record '微信已登录（检测到微信主窗口）；发布前仍需在授权窗点「允许」，脚本会自动点。'
  }
  elseif ($loginFound) { Record '警告：微信停在登录界面（未进入主界面）。请点微信窗口里的「登录」并在手机上确认，否则拿不到授权确认窗。' }
  else { Record '提示：未检测到微信主窗口，请确认微信已启动并处于登录状态。' }
}
else { Record '提示：未发现运行中的微信，实际执行前请安装并登录电脑版微信。' }
foreach ($f in $failures) { Record ('失败：' + $f) }
if ($failures.Count -eq 0) { Record '环境检查通过（未登录、未采集、未发布）' }
$report | Set-Content -LiteralPath (Join-Path $logDir 'environment-check.txt') -Encoding UTF8
if ($PassThru) { $report }
if ($failures.Count -gt 0) { throw ($failures -join "`n") }

