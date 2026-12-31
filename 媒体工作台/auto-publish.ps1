# 自动发布视频 + 采集视频数据（媒体工作台）
# 用法见 自动发布.bat / 使用说明.txt
param(
  [string]$BatchRoot = '',
  [string]$Accounts = '',
  [int]$Profile = 5,
  [ValidateRange(0,65535)][int]$Port = 0,
  [ValidateSet('publish', 'draft')][string]$Mode = 'publish',
  [switch]$AllPublish,
  [switch]$CollectOnly,
  [switch]$DryRun,
  [switch]$Yes,
  [switch]$SkipCollect,
  [switch]$AutoRestartWechat,
  [switch]$StartDSH,
  [switch]$OpenDashboard,
  [switch]$NoPause,
  [switch]$KeepBrowser,
  [switch]$TestBrowser,
  [switch]$ReadAccounts,
  [switch]$OpenCreateOnly,
  [switch]$SwitchInSession,
  [switch]$NoOriginal,
  [string]$OnlyAccounts = '',
  [string]$LogFile = '',
  [string]$SkillRoot = '',
  [string]$Workspace = '',
  [string]$Ffprobe = ''
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
$ScriptRoot = $PSScriptRoot
. (Join-Path $ScriptRoot 'portable-settings.ps1')
foreach ($key in @('Workspace','SkillRoot','Ffprobe')) {
  if (-not $PSBoundParameters.ContainsKey($key) -and $PortableSettings.$key) {
    Set-Variable -Name $key -Value (Resolve-PortablePath $PortableSettings.$key)
  }
}
foreach ($key in @('Workspace','SkillRoot','Ffprobe')) {
  $val = Get-Variable -Name $key -ValueOnly
  if ($val -and -not [System.IO.Path]::IsPathRooted($val)) {
    Set-Variable -Name $key -Value ([System.IO.Path]::GetFullPath((Join-Path (Get-Location).Path $val)))
  }
}
$ToolsRoot = Join-Path $SkillRoot 'tools\sph'
# 默认用 CDP 清站点登录态（1~2 秒、结果确定）；保留浏览器手工调试时才走界面「退出登录」。
if ($KeepBrowser) { $env:SPH_UI_LOGOUT = '1' } else { Remove-Item Env:\SPH_UI_LOGOUT -ErrorAction SilentlyContinue }
$LogDir = Join-Path $ScriptRoot 'logs'
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
if ($LogFile) {
  if (-not [System.IO.Path]::IsPathRooted($LogFile)) { $LogFile = [System.IO.Path]::GetFullPath((Join-Path (Get-Location).Path $LogFile)) }
  $logParent = Split-Path -Parent $LogFile
  if ($logParent) { New-Item -ItemType Directory -Force -Path $logParent | Out-Null }
  $script:LogFile = $LogFile
} else {
  $script:LogFile = Join-Path $LogDir ((Get-Date -Format 'yyyyMMdd-HHmmss') + '.log')
}
function Find-NodeExe {
  $bundled = Resolve-PortablePath $PortableSettings.Node
  if (Test-Path -LiteralPath $bundled) { return $bundled }
  throw "缺少内置 Node：$bundled，请重新完整解压整合包。"
}
function Find-WindowsPowerShell {
  $sys = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  if (Test-Path -LiteralPath $sys) { return $sys }
  return (Join-Path $PSHOME 'powershell.exe')
}
$script:Node = Find-NodeExe
$script:WinPS = Find-WindowsPowerShell
$script:BrowserStarted = $false
$script:BrowserProc = $null
$script:ReusedBrowser = $false
$script:AccountResults = @()
$script:ExceptionMessage = ''
$script:Workspace = $Workspace
$script:RequestedPort = $Port
$script:Port = $Port
$script:ExitCode = 0
$script:TotalLoginTriggers = 0
$script:MaxLoginTriggers = 3
$plan = @()
if ($Mode -eq 'draft' -and $AllPublish) {
  [Console]::Error.WriteLine('「仅存草稿」与「全部直接发表」不能同时使用：草稿模式不会发表视频。')
  exit 1
}

function Write-Log {
  param([string]$Message, [string]$Level = 'INFO')
  $line = '[{0}] [{1}] {2}' -f (Get-Date -Format 'HH:mm:ss'), $Level, $Message
  Write-Host $line
  try { Add-Content -LiteralPath $script:LogFile -Value $line -Encoding UTF8 } catch {}
}

# Previous is the preceding video's confirmed or explicitly selected publication time.
function Get-WeChatPublishTime([int]$Index, [datetime]$Previous, [string]$Specified, [bool]$DirectOnly, [bool]$Draft) {
  if ($Draft) { return }
  if ($Specified) {
    return [datetime]::ParseExact($Specified, 'yyyy-MM-dd HH:mm', [Globalization.CultureInfo]::InvariantCulture)
  }
  if ($Index -gt 1 -and -not $DirectOnly) {
    return $Previous.Date.AddHours($Previous.Hour + 1).AddMinutes($Previous.Minute)
  }
}

function Invoke-Node {
  param([string[]]$Arguments, [string]$WorkingDirectory = $script:Workspace)
  Push-Location -LiteralPath $WorkingDirectory
  $oldEAP = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $script:LastFailReason = ''
    $script:CopySchedule = ''
    # 按行输出，让工作台在上传期间就能看到进度和微信提示。
    & $script:Node @Arguments 2>&1 | ForEach-Object {
        $s = "$_"
        if ($Arguments[0] -like '*read-copy.mjs' -and $s -match '^文案指定定时发表：(\d{4}-\d{2}-\d{2} \d{2}:\d{2})') { $script:CopySchedule = $Matches[1] }
        Write-Host $s
        Add-Content -LiteralPath $script:LogFile -Value $s -Encoding UTF8
        if ($s -match 'FAIL_REASON:\s*(.+)$') { $script:LastFailReason = $Matches[1].Trim() }
        elseif (-not $script:LastFailReason -and $s -match '^(?:Error|TypeError|ReferenceError):\s*(.+)$') { $script:LastFailReason = $Matches[1].Trim() }
    }
    return $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $oldEAP
    Pop-Location
  }
}


function Test-LocalPort([int]$Number) {
  $client = New-Object Net.Sockets.TcpClient
  try {
    $pending = $client.BeginConnect('127.0.0.1', $Number, $null, $null)
    if (-not $pending.AsyncWaitHandle.WaitOne(300)) { return $false }
    $client.EndConnect($pending)
    return $true
  } catch { return $false } finally { $client.Dispose() }
}

function Test-WeChatReady {
  # 登录页实际探测的是 13013/13014/13015/14013/14014/14015（见 qrconnect 的 check-login 请求）；
  # 微信 4.2 实测只监听 14013/14016/14019/14022/14023，这里全部纳入，避免误判。
  $ports = @(14013, 13015, 13013, 13014, 14014, 14015, 14016, 14019, 14022, 14023)
  foreach ($number in $ports) { if (Test-LocalPort $number) { return $true } }
  return $false
}

function Ensure-WeChat {
  if (Test-WeChatReady) {
    Write-Log '微信快捷登录服务正常（端口已监听）'
    $quick = @()
    try {
      foreach ($line in (& netstat.exe -ano -p tcp 2>$null)) {
        if ($line -match 'LISTENING' -and $line -match ':13015\s') { $quick = @($line); break }
      }
    } catch {}
    if (-not $quick.Count) {
      Write-Log '微信 4.x 未监听 13015（4.2 实际走 14013/14016），登录页会自行探测快捷登录入口' 'INFO'
    }
    return
  }
  if (-not $AutoRestartWechat) { Write-Log '未检测到常见微信端口，将以登录页的实际入口为准'; return }
  Write-Log '微信快捷登录服务未监听，尝试重启微信客户端…' 'WARN'
  $proc = Get-Process Weixin -ErrorAction SilentlyContinue | Select-Object -First 1
  $exe = ''
  if ($proc -and $proc.Path) { $exe = $proc.Path }
  if (-not (Test-Path -LiteralPath $exe)) { throw "找不到微信客户端：$exe" }
  Get-Process Weixin -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 2
  Start-Process -FilePath $exe | Out-Null
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Seconds 2
    if (Test-WeChatReady) { Write-Log '微信已重启，快捷登录端口恢复'; return }
  }
  throw '微信重启后快捷登录端口仍未出现，请手动登录微信（可能需要扫码）后重试。'
}

function Get-WeChatSession {
  # 快速自检：微信是否还在登录、快捷登录端口是否还在。
  # 换账号时上一个号的站点登录态已清空，这一步能提前发现“微信掉登录”，
  # 避免白等 75 秒登录超时。
  $ports = @()
  foreach ($p in 14013, 13015, 13013, 13014, 14014, 14015, 14016) {
    $client = New-Object Net.Sockets.TcpClient
    try {
      $pending = $client.BeginConnect('127.0.0.1', $p, $null, $null)
      if ($pending.AsyncWaitHandle.WaitOne(150)) { $client.EndConnect($pending); $ports += $p }
    } catch {} finally { $client.Dispose() }
  }
  if (-not (Get-Process Weixin, WeChat -ErrorAction SilentlyContinue)) {
    return [pscustomobject]@{ State = 'no-process'; Ports = $ports }
  }
  $main = $false; $login = $false; $big = $false; $iconic = $false
  try {
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes -ErrorAction Stop
    $desktop = [Windows.Automation.AutomationElement]::RootElement
    foreach ($w in $desktop.FindAll([Windows.Automation.TreeScope]::Children, [Windows.Automation.Condition]::TrueCondition)) {
      try { $proc = Get-Process -Id $w.Current.ProcessId -ErrorAction Stop } catch { continue }
      if ($proc.ProcessName -notin @('Weixin', 'WeChat')) { continue }
      $cls = $w.Current.ClassName
      if ($cls -like '*Login*') { $login = $true; continue }
      # 最小化/托盘时 UIA 的 BoundingRectangle 是 -∞ 或 NaN：窗口仍在，只是需要恢复。
      $rect = $w.Current.BoundingRectangle
      $isIconic = [double]::IsNaN($rect.Width) -or [double]::IsInfinity($rect.Width) -or $rect.Width -le 0
      if ($cls -like '*MainWindow*') {
        $main = $true
        if ($isIconic) { $iconic = $true }
        break
      }
      if ($isIconic) { $big = $true; $iconic = $true; break }
      # 微信 4.x 主窗口也可能是 Qt 窗口（Qt51514QWindowIcon），用尺寸兜底；
      # 多开时另一个实例可能弹着登录窗，主窗口存在就仍算已登录。
      if ($rect.Width -ge 700 -and $rect.Height -ge 500) { $big = $true; break }
    }
  } catch {}
  if ($main -or $big) { return [pscustomobject]@{ State = 'ready'; Ports = $ports; Iconic = $iconic } }
  if ($login) { return [pscustomobject]@{ State = 'not-logged-in'; Ports = $ports; Iconic = $false } }
  return [pscustomobject]@{ State = 'unknown'; Ports = $ports; Iconic = $false }
}

function Write-WeChatCheck([string]$When) {
  Restore-WeChatMainWindow
  try { $session = Get-WeChatSession } catch {
    Write-Log ("微信自检（{0}）失败：{1}" -f $When, $_.Exception.Message) 'WARN'
    return $true
  }
  $portText = if (@($session.Ports).Count -gt 0) { (@($session.Ports) -join ',') } else { '无' }
  # 同一状态连续出现时降级为 INFO，避免 10 个账号刷 20 条 WARN
  $key = ('{0}|{1}' -f $session.State, [bool]$session.Iconic)
  $repeat = ($script:LastWeChatKey -eq $key)
  $script:LastWeChatKey = $key
  switch ($session.State) {
    'ready' {
      if ($session.Iconic) {
        $level = if ($repeat) { 'INFO' } else { 'WARN' }
        Write-Log ("微信自检（{0}）：已登录，但微信窗口处于最小化/托盘状态；快捷登录端口：{1}。建议先恢复微信窗口，否则可能不弹授权确认窗" -f $When, $portText) $level
      } else {
        Write-Log ("微信自检（{0}）：已登录；快捷登录端口：{1}" -f $When, $portText)
      }
      return $true
    }
    'not-logged-in' {
      Write-Log ("微信自检（{0}）：微信停在登录界面（未进入主界面），无法拿到授权确认窗" -f $When) 'WARN'
      return $false
    }
    'no-process' {
      Write-Log ("微信自检（{0}）：未发现微信进程，请先打开并登录微信" -f $When) 'WARN'
      return $false
    }
    default {
      if (@($session.Ports).Count -gt 0) {
        Write-Log ("微信自检（{0}）：未检测到微信主窗口（可能藏在托盘或处于受限桌面会话），但快捷登录端口已监听（{1}），继续尝试发起快捷登录；若自动点击未命中请手动点微信「允许」" -f $When, $portText) 'WARN'
        return $true
      }
      Write-Log ("微信自检（{0}）：微信窗口异常（未检测到主窗口，且无快捷登录端口）；快捷登录端口：{1}" -f $When, $portText) 'WARN'
      return $false
    }
  }
}

function Assert-WeChatReady([string]$Account) {
  if (Write-WeChatCheck '登录前') { return $true }
  Write-Log ("微信未就绪，跳过账号：{0}。请先打开并登录电脑版微信（新设备可能要手机确认），再双击「环境检查.cmd」确认「微信已登录」后重跑。" -f $Account) 'ERROR'
  return $false
}

function Ensure-Path([string]$Path, [string]$Label) {
  if (-not (Test-Path -LiteralPath $Path)) { throw "缺少$Label：$Path" }
}

function Find-Ffprobe {
  if ($Ffprobe -and (Test-Path -LiteralPath $Ffprobe)) { return $Ffprobe }
  $candidates = @(
    (Join-Path $SkillRoot 'dy\ffmpeg\ffmpeg-9.0.2-essentials_build\bin\ffprobe.exe'),
    (Join-Path $Workspace 'dy\ffmpeg\ffmpeg-9.0.2-essentials_build\bin\ffprobe.exe')
  )
  foreach ($c in $candidates) { if (Test-Path -LiteralPath $c) { return $c } }
  $cmd = Get-Command ffprobe -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  return ''
}

function Get-KnownAccountNames {
  $names = @()
  try {
    $summary = Join-Path $Workspace '视频号复盘\data-summary.json'
    if (Test-Path -LiteralPath $summary) {
      $data = Get-Content -LiteralPath $summary -Raw -Encoding UTF8 | ConvertFrom-Json
      $names = @($data.accounts | ForEach-Object { $_.name })
    }
  } catch {}
  $accountFile = Join-Path $ScriptRoot 'accounts.txt'
  if (Test-Path -LiteralPath $accountFile) { $names += @(Get-Content -LiteralPath $accountFile -Encoding UTF8 | ForEach-Object { $_.Trim() } | Where-Object { $_ -and -not $_.StartsWith('#') }) }
  # 微信里实际已接入的视频号（可能比 accounts.txt / 历史数据多），
  # 也要算作“已知账号”，否则新号会被目录层级校验误判成“选错目录”。
  try {
    $wechatAccounts = Join-Path $Workspace 'wechat-accounts.json'
    if (Test-Path -LiteralPath $wechatAccounts) {
      $wa = Get-Content -LiteralPath $wechatAccounts -Raw -Encoding UTF8 | ConvertFrom-Json
      $names += @($wa | Where-Object { -not $_.removed } | ForEach-Object { $_.name })
    }
  } catch {}
  # 已采集过的账号目录
  try {
    $sph = Join-Path $Workspace '.data\sph'
    if (Test-Path -LiteralPath $sph) {
      $names += @(Get-ChildItem -LiteralPath $sph -Directory | ForEach-Object { $_.Name })
    }
  } catch {}
  return @($names | Where-Object { $_ } | Select-Object -Unique)
}

function Resolve-BatchRoot {
  param([string]$Root)
  $cur = $Root
  $known = @(Get-KnownAccountNames)
  for ($i = 0; $i -lt 3; $i++) {
    $dirs = @(Get-ChildItem -LiteralPath $cur -Directory -ErrorAction SilentlyContinue)
    $files = @(Get-ChildItem -LiteralPath $cur -File -Filter '*.mp4' -ErrorAction SilentlyContinue)
    if ($dirs.Count -ne 1 -or $files.Count -gt 0) { break }
    $childName = $dirs[0].Name -replace '^\d+_', ''
    if ($dirs[0].Name -match '^\d+_' -or $known.Count -eq 0 -or $known -contains $childName) { break }
    $child = $dirs[0].FullName
    $childFiles = @(Get-ChildItem -LiteralPath $child -File -Filter '*.mp4' -ErrorAction SilentlyContinue)
    $grandHas = $childFiles.Count -gt 0
    if (-not $grandHas) {
      foreach ($d in (Get-ChildItem -LiteralPath $child -Directory -ErrorAction SilentlyContinue)) {
        if (@(Get-ChildItem -LiteralPath $d.FullName -File -Filter '*.mp4' -ErrorAction SilentlyContinue).Count -gt 0) { $grandHas = $true; break }
      }
    }
    if ($grandHas) { $cur = $child; continue }
    break
  }
  return $cur
}

function Get-AccountPlan {
  param([string]$Root)
  $resolved = Resolve-BatchRoot $Root
  if ($resolved -ne $Root) { Write-Log "素材目录多套了一层，已自动进入：$resolved" }
  $Root = $resolved
  $list = @()
  foreach ($dir in (Get-ChildItem -LiteralPath $Root -Directory | Sort-Object Name)) {
    $name = $dir.Name -replace '^\d+_', ''
    $videos = @()
    $direct = @(Get-ChildItem -LiteralPath $dir.FullName -File -Filter '*.mp4' -ErrorAction SilentlyContinue)
    if ($direct.Count -gt 0) {
      $videos += $dir.FullName
    } else {
      foreach ($sub in (Get-ChildItem -LiteralPath $dir.FullName -Directory | Sort-Object Name)) {
        $mp4 = @(Get-ChildItem -LiteralPath $sub.FullName -File -Filter '*.mp4' -ErrorAction SilentlyContinue)
        if ($mp4.Count -gt 0) { $videos += $sub.FullName }
      }
    }
    if ($videos.Count -gt 0) {
      $list += [pscustomobject]@{ Name = $name; Dir = $dir.FullName; Videos = $videos }
    } else {
      Write-Log "跳过（没有 mp4）：$($dir.FullName)" 'WARN'
    }
  }
  return $list
}

function Get-Landscape([string]$File) {
  # 读取显示方向：考虑手机视频的旋转信息（rotate 90/270 时宽高互换）；正方形按竖屏处理
  if (-not $script:Ffprobe) { return $false }
  try {
    $json = (& $script:Ffprobe -v error -select_streams v:0 -show_entries 'stream=width,height:stream_tags=rotate:stream_side_data=rotation' -of json $File 2>$null) -join "`n"
    $info = $json | ConvertFrom-Json
    $st = @($info.streams)[0]
    $w = [int]$st.width; $h = [int]$st.height
    $rot = 0
    try { if ($st.tags -and $st.tags.rotate) { $rot = [int]$st.tags.rotate } } catch {}
    try { foreach ($sd in @($st.side_data_list)) { if ($null -ne $sd.rotation) { $rot = [int]$sd.rotation } } } catch {}
    if ([math]::Abs($rot) % 180 -eq 90) { $t = $w; $w = $h; $h = $t }
    return ($w -gt $h)
  } catch {}
  return $false
}


function Stop-ProcessTree([int]$ProcessId) {
  try {
    $tk = Start-Process -FilePath taskkill.exe -ArgumentList @('/PID', $ProcessId, '/T', '/F') -PassThru -WindowStyle Hidden
    if (-not $tk.WaitForExit(4000)) {
      try { $tk.Kill() } catch {}
      Stop-Process -Id $ProcessId -Force -ErrorAction SilentlyContinue
    }
  } catch { try { Stop-Process -Id $ProcessId -Force -ErrorAction SilentlyContinue } catch {} }
}

function Stop-PortOwner([int]$Port) {
  if ($Port -le 0) { return }
  try {
    foreach ($line in (& netstat.exe -ano -p tcp 2>$null)) {
      if ($line -notmatch 'LISTENING') { continue }
      $fields = @($line.Trim() -split '\s+')
      if ($fields.Count -lt 5) { continue }
      if ($fields[1] -notmatch (':' + $Port + '$')) { continue }
      $ownerId = 0
      if ([int]::TryParse($fields[4], [ref]$ownerId) -and $ownerId -gt 0) { Stop-ProcessTree $ownerId }
    }
  } catch {}
}

function Stop-LeftoverBrowsers {
  # 不依赖 WMI：用上次残留的 DevToolsActivePort 找到端口，再按端口占用者结束进程树
  $root = Join-Path $ScriptRoot '.browser'
  if (-not (Test-Path -LiteralPath $root)) { return }
  foreach ($dir in @(Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue)) {
    # 批量任务之间保留的窗口由对应发布任务接管，其他任务不能按端口强杀。
    if (Test-Path -LiteralPath (Join-Path $dir.FullName 'workbench-session')) { continue }
    $portFile = Join-Path $dir.FullName 'DevToolsActivePort'
    if (Test-Path -LiteralPath $portFile) {
      try {
        $stalePort = [int](Get-Content -LiteralPath $portFile -TotalCount 1 -ErrorAction Stop)
        if ($stalePort -gt 0 -and $stalePort -lt 65536) {
          Stop-PortOwner $stalePort
          Write-Log "清理上次残留的浏览器会话（端口 $stalePort）" 'WARN'
        }
      } catch {}
    }
    if ($dir.Name -like 'persist-*') {
      try { Remove-Item -LiteralPath $portFile -Force -ErrorAction SilentlyContinue } catch {}
    } else {
      try { Remove-Item -LiteralPath $dir.FullName -Recurse -Force -ErrorAction SilentlyContinue } catch {}
    }
  }
}

function Stop-StaleBrowser {
  Stop-PermissionWatcher
  if ($script:BrowserProc) {
    try { if (-not $script:BrowserProc.HasExited) { Stop-ProcessTree $script:BrowserProc.Id } } catch {}
    $script:BrowserProc = $null
  }
  Stop-PortOwner $script:Port
  Start-Sleep -Milliseconds 1200
  Remove-OwnedProfile
  $script:BrowserStarted = $false
}

function Remove-OwnedProfile {
  if (-not $script:ProfileDir) { return }
  if ((Split-Path $script:ProfileDir -Leaf) -like 'persist-*') {
    $portFile = Join-Path $script:ProfileDir 'DevToolsActivePort'
    try { Remove-Item -LiteralPath $portFile -Force -ErrorAction SilentlyContinue } catch {}
    $script:ProfileDir = $null
    return
  }
  $root = [IO.Path]::GetFullPath((Join-Path $ScriptRoot '.browser')) + [IO.Path]::DirectorySeparatorChar
  $target = [IO.Path]::GetFullPath($script:ProfileDir)
  if (-not $target.StartsWith($root, [StringComparison]::OrdinalIgnoreCase)) { throw '拒绝清理工作目录之外的浏览器配置' }
  if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force -ErrorAction SilentlyContinue }
  $script:ProfileDir = $null
}

function Connect-PublishBrowser {
  if (-not $SwitchInSession -or $script:RequestedPort -or -not $AllPublish -or -not $SkipCollect -or
      $CollectOnly -or $TestBrowser -or $OpenCreateOnly -or $ReadAccounts) { return $false }
  $dir = Join-Path $ScriptRoot ('.browser\persist-sph-' + $Profile)
  $portFile = Join-Path $dir 'DevToolsActivePort'
  if (-not (Test-Path -LiteralPath $portFile)) { return $false }
  $endpoint = @(Get-Content -LiteralPath $portFile -Encoding UTF8)
  if ($endpoint.Count -lt 2 -or $endpoint[0] -notmatch '^\d{1,5}$') { throw '视频号窗口标识不完整，请核对窗口后重试' }
  $existingPort = [int]$endpoint[0]
  if ($existingPort -lt 1 -or $existingPort -gt 65535) { throw '视频号窗口调试端口无效' }
  if (-not (Test-LocalPort $existingPort)) { return $false }
  $marker = Join-Path $dir 'workbench-session'
  if (-not (Test-Path -LiteralPath $marker) -or
      (Get-Content -LiteralPath $marker -Raw -Encoding UTF8).Trim() -cne $endpoint[1]) {
    throw '视频号窗口不是上次批量任务保留的窗口，请先核对并关闭旧窗口'
  }
  $code = Invoke-Node @((Join-Path $ScriptRoot 'wechat-session.mjs'),'reuse',$dir,"$existingPort") $ScriptRoot
  if ($code -ne 0) { throw '无法安全复用视频号窗口，请检查是否有未保存的作品或多个标签页' }
  $script:Port = $existingPort
  $script:ProfileDir = $dir
  $script:BrowserStarted = $true
  $script:ReusedBrowser = $true
  Start-PermissionWatcher
  Write-Log '已复用批量发布的视频号助手窗口，正在核对当前身份'
  return $true
}

function Start-Browser {
  if (Connect-PublishBrowser) { return }
  $edge = Find-EdgeExe
  Stop-LeftoverBrowsers
  if (-not $edge) { throw '找不到本地浏览器（chrome.exe / msedge.exe）' }
  $browserLabel = if ($edge -match 'chrome\.exe$') { 'Google Chrome' } else { 'Edge' }
  # 不关闭占用同一端口的其他会话。
  if ($script:RequestedPort -and (Test-LocalPort $script:RequestedPort)) { throw "调试端口 $($script:Port) 已被占用，请关闭旧任务或用 -Port 指定其他端口。" }
  # 每次尝试都用唯一 profile，彻底避免 Singleton 锁/残留会话导致 NO_CDP
  for ($attempt = 1; $attempt -le 2; $attempt++) {
    Stop-StaleBrowser
    $script:Port = $script:RequestedPort
    if ($SwitchInSession) {
      $profileDir = Join-Path $ScriptRoot ('.browser\persist-sph-' + $Profile)
      $script:ProfileDir = $profileDir
      Write-Log "启动 $browserLabel 持久化窗口（第 $attempt 次，profile persist-$Profile，端口 $($script:Port)）"
    } else {
      $profileDir = Join-Path $ScriptRoot ('.browser\browser-sph-' + $Profile + '-run-' + [guid]::NewGuid().ToString('N').Substring(0,8))
      $script:ProfileDir = $profileDir
      Write-Log "启动 $browserLabel 调试窗口（第 $attempt 次，profile $Profile-run，端口 $($script:Port)）"
    }
    try {
      New-Item -ItemType Directory -Force -Path $profileDir | Out-Null
    } catch {}
    $args = @(
      "--remote-debugging-port=$($script:Port)",
      "--user-data-dir=`"$profileDir`"",
      '--no-first-run',
      '--no-default-browser-check',
      '--no-proxy-server',
      '--host-resolver-rules="MAP localhost.weixin.qq.com 127.0.0.1"',
      '--disable-sync',
      '--disable-backgrounding-occluded-windows',
      '--disable-site-isolation-trials',
      '--disable-features=msSyncPromo,EdgeSyncPromo,SigninPromo,msImplicitSignin,msFeedback,LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets,PrivateNetworkAccessRespectPreflightResults',
      '--mute-audio',
      '--window-size=1200,900',
      '--window-position=400,150',
      '--remote-allow-origins=*',
      'https://channels.weixin.qq.com/platform'
    )
    $script:BrowserProc = Start-Process -FilePath $edge -ArgumentList $args -PassThru
    $portUp = $false
    for ($i = 0; $i -lt 40; $i++) {
      Start-Sleep -Milliseconds 500
      try {
        if ($script:RequestedPort -eq 0) {
          $portFile = Join-Path $profileDir 'DevToolsActivePort'
          $assigned = [int](Get-Content -LiteralPath $portFile -TotalCount 1 -ErrorAction Stop)
          if ($assigned -lt 1 -or $assigned -gt 65535) { continue }
          $script:Port = $assigned
        }
        $null = Invoke-WebRequest -Uri "http://127.0.0.1:$($script:Port)/json/version" -UseBasicParsing -TimeoutSec 3
        $portUp = $true
        break
      } catch {}
    }
    if ($portUp) {
      $healthy = $false
      for ($i = 0; $i -lt 45; $i++) {
        if (-not $TestBrowser) { $null = Invoke-Node @((Join-Path $ScriptRoot 'permission-watch.mjs'), "$($script:Port)", '--once') $ScriptRoot }
        $check = Invoke-Node @((Join-Path $ScriptRoot 'browser-check.mjs'), "$($script:Port)") $ScriptRoot
        if ($check -eq 0) { $healthy = $true; break }
        Start-Sleep -Seconds 1
      }
      if ($healthy) {
        Write-Log "$browserLabel 调试端口已就绪，视频号助手页面加载正常"
        $script:BrowserStarted = $true
        if (-not $TestBrowser) { Start-PermissionWatcher }
        return
      }
      Write-Log "$browserLabel 页面是空白/无响应，清理后重试…" 'WARN'
    } else {
      Write-Log "$browserLabel 调试端口没有响应，清理后重试…" 'WARN'
    }
    Stop-StaleBrowser
    Start-Sleep -Seconds 2
  }
  throw "$browserLabel 调试窗口启动失败（页面空白或 CDP 无响应），已清理并重试 2 次；请稍后再试。"
}

function Start-PermissionWatcher {
  try {
    if ($script:PermWatcher -and -not $script:PermWatcher.HasExited) { return }
    $watcherPath = Join-Path $ScriptRoot 'permission-watch.mjs'
    $script:PermWatcher = Start-Process -FilePath $script:Node -ArgumentList @(('"' + $watcherPath + '"'), "$($script:Port)") -PassThru -WindowStyle Hidden
    Write-Log '已启动权限弹窗监听（自动点允许）'
  } catch { Write-Log "权限监听启动失败：$($_.Exception.Message)" 'WARN' }
}
function Stop-PermissionWatcher {
  try { if ($script:PermWatcher -and -not $script:PermWatcher.HasExited) { Stop-Process -Id $script:PermWatcher.Id -Force -ErrorAction SilentlyContinue } } catch {}
}
function Close-Browser {
  Stop-PermissionWatcher
  if (-not $script:ProfileDir) { return }
  if ($KeepBrowser) {
    if ($SwitchInSession -and $AllPublish -and $SkipCollect -and $script:BrowserStarted -and -not $script:RequestedPort) {
      $portFile = Join-Path $script:ProfileDir 'DevToolsActivePort'
      $endpoint = @(Get-Content -LiteralPath $portFile -Encoding UTF8 -ErrorAction SilentlyContinue)
      if ($endpoint.Count -ge 2 -and $endpoint[0] -eq "$($script:Port)") {
        try {
          Set-Content -LiteralPath (Join-Path $script:ProfileDir 'workbench-session') -Value $endpoint[1] -Encoding UTF8
          Write-Log '保留当前视频号窗口，下一条继续使用'
        } catch { Write-Log '未能标记批量发布窗口，下一条开始前请核对窗口' 'WARN' }
      }
      $script:ProfileDir = $null
    }
    return
  }
  if ($script:ReusedBrowser) {
    $code = Invoke-Node @((Join-Path $ScriptRoot 'wechat-session.mjs'),'close',$script:ProfileDir,"$($script:Port)") $ScriptRoot
    if ($code -eq 0) { Write-Log '已正常关闭批量发布窗口，未退出视频号登录' }
    else { Write-Log '视频号窗口状态有变化，已保留窗口供核对' 'WARN' }
    $script:ProfileDir = $null
    $script:ReusedBrowser = $false
    $script:BrowserStarted = $false
    $script:Port = 0
    return
  }
  Write-Log '关闭视频号助手调试窗口…'
  Stop-StaleBrowser
  Write-Log '已关闭本次视频号助手窗口'
}

function Reset-BrowserSession {
  param([int]$LogoutCode)
  if ($LogoutCode -eq 0) { return }
  Write-Log "退出登录未确认（logout-flow 退出码 $LogoutCode），可能导致下一个账号串号" 'WARN'
  if ($KeepBrowser) {
    Write-Log '本次保留了浏览器：继续前请手工确认已退出登录' 'WARN'
    return
  }
  Write-Log '重启调试浏览器以清理登录状态…'
  try { Close-Browser } catch {}
  Start-Sleep -Seconds 1
  Start-Browser
  Start-Sleep -Seconds 2
}

function Invoke-LoginStep([int]$Seconds,[string]$Exe,[string[]]$Params) {
  $remaining = [math]::Floor(($script:LoginDeadline - [datetime]::UtcNow).TotalSeconds)
  $limit = [math]::Min($Seconds,$remaining)
  if ($limit -lt 1) { return 124 }
  return Invoke-Node (@((Join-Path $ScriptRoot 'login-step.mjs'),"$limit",$Exe)+$Params) $ScriptRoot
}

function Get-LoginDecision([double]$Elapsed,[bool]$Requested,[bool]$Authorized,[double]$AuthorizedFor,[bool]$GraceGiven) {
  if (-not $Requested -and $Elapsed -ge 15) { return 'fail-no-entry' }
  if ($Requested -and -not $Authorized -and -not $GraceGiven -and $Elapsed -ge 12) { return 'grace' }
  if ($Authorized -and $AuthorizedFor -ge 20) { return 'fail-slow-identity' }
  return 'continue'
}

function Clear-WeChatAuthDialogs {
  # 微信的授权确认窗会“排队”：每次点快捷登录都会新开一个，实测两个浏览器各点一次后
  # 会有两个 562x401 弹窗并存；一次点「允许」只核销一个请求。
  # 之前失败重试留下的弹窗会积压，脚本再点就点到旧请求上 → 平台拿不到身份
  # （现象：已确认授权，但 AUTH 一直 300330）。
  # 所以在每次登录前先把残留的授权弹窗关掉，保证“点了就是当前这次请求”。
  $closed = 0
  try {
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes -ErrorAction Stop
    if (-not ('LocalCloseWin' -as [type])) {
      Add-Type -Namespace LocalClose -Name Win -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);' -ErrorAction Stop
    }
    $desktop = [Windows.Automation.AutomationElement]::RootElement
    foreach ($w in $desktop.FindAll([Windows.Automation.TreeScope]::Children,[Windows.Automation.Condition]::TrueCondition)) {
      try { $p = Get-Process -Id $w.Current.ProcessId -ErrorAction Stop } catch { continue }
      if ($p.ProcessName -notmatch '^(Weixin|WeChat)') { continue }
      $cls = $w.Current.ClassName
      if ($cls -like '*Login*') { continue }   # 微信自己的登录窗不能关
      $rc = $w.Current.BoundingRectangle
      if ([double]::IsNaN($rc.Width) -or [double]::IsInfinity($rc.Width)) { continue }
      # 授权弹窗是窄的浮窗（实测 562x401）；主窗口 1300+ 不要碰
      if ($rc.Width -lt 300 -or $rc.Width -gt 900 -or $rc.Height -lt 200 -or $rc.Height -gt 700) { continue }
      $h = [IntPtr]$w.Current.NativeWindowHandle
      if ($h -eq [IntPtr]::Zero) { continue }
      [void][LocalClose.Win]::PostMessage($h, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)  # WM_CLOSE
      $closed++
    }
  } catch {}
  if ($closed -gt 0) { Start-Sleep -Milliseconds 600 }
  return $closed
}

. (Join-Path $ScriptRoot 'restore-wechat.ps1')

function Invoke-LoginAttempts([string]$Nick,[switch]$List) {
  $loginStart=[datetime]::UtcNow
  # 先清掉上次遗留的授权弹窗，否则这次点「允许」可能核销到旧请求上
  $staleDialogs = Clear-WeChatAuthDialogs
  if ($staleDialogs -gt 0) {
    Write-Log ("已清理 $staleDialogs 个残留的微信授权弹窗（避免点到上一次的旧请求）")
  }
  Restore-WeChatMainWindow
  $script:LoginDeadline=$loginStart.AddSeconds(75)
  $auth=@((Join-Path $ScriptRoot 'auth-check.mjs'),"$Port")
  if (-not $List) { $auth += $Nick }
  $selector=Join-Path $ToolsRoot 'select-account.mjs'
  $requested=$false
  $triggerAttempts = 0
  $confirmMisses = 0
  $confirmGrace = $false
  $retriggered = $false
  $script:EntryRetried = $false
  $authorizedAt = $null
  $lastProgress = $loginStart

  $selected=$false
  $attemptedDirect=$false
  $manualSwitch=$false
  $authorized=$false
  $lastState=''
  while ([datetime]::UtcNow -lt $script:LoginDeadline) {
    $code=Invoke-LoginStep 6 $script:Node $auth
    if ($code -eq 0 -and -not $List) { Write-Log "目标账号身份已确认：$Nick"; return $true }
    # 包括批次最后一条。直切失败且复核仍是其他号，才允许退出助手一次。
    $inBatch = $script:ReusedBrowser -or ($SwitchInSession -and $AllPublish -and $SkipCollect)
    if ($code -eq 4 -and (-not $inBatch -or $attemptedDirect) -and -not $List -and -not $script:LogoutAttempted -and
        (-not $selected -or [datetime]::UtcNow -ge $verifyUntil)) {
      $script:LogoutAttempted=$true
      $selected=$false
      $manualSwitch=$false
      Write-Log "账号不符，正在退出当前视频号，目标：$Nick"
      $script:LoginDeadline=[datetime]::UtcNow.AddSeconds(30)
      $logout=Invoke-LoginStep 26 $script:Node @($selector,"$Port",'--logout-mismatch',$Nick)
      if ($logout -eq 10) { continue }
      if ($logout -eq 11) {
        Write-Log "已在微信授权后的账号选择页，正在切换视频号：$Nick"
        $script:LoginDeadline=[datetime]::UtcNow.AddSeconds(45)
        continue
      }
      if ($logout -ne 0) {
        Write-Log "未确认视频号助手已退出，已停止：$Nick" 'ERROR'
        $script:SwitchFailed=$true
        return $false
      }
      Write-Log "已退出当前视频号，正在重新登录并按登记角色选择：$Nick"
      $requested=$false
      $authorized=$false
      $authorizedAt=$null
      $confirmGrace=$false
      $retriggered=$false
      $triggerAttempts=0
      $script:EntryRetried=$false
      $loginStart=[datetime]::UtcNow
      $script:LoginDeadline=$loginStart.AddSeconds(90)
      continue
    }
    if ($selected) {
      if (-not $manualSwitch -and [datetime]::UtcNow -ge $verifyUntil) {
        if ($inBatch -and $script:LogoutAttempted -and $code -eq 4) {
          Write-Log "重新选号后仍不是目标视频号，已停止：$Nick" 'ERROR'
          $script:SwitchFailed=$true
          return $false
        }
        $manualSwitch=$true
        Write-Log "请手动切换视频号：$Nick（请在视频号助手账号列表中选择，等待 90 秒，核对成功后继续）" 'WARN'
        $script:LoginDeadline=[datetime]::UtcNow.AddSeconds(90)
      }
      Start-Sleep -Milliseconds 1500
      continue
    }
    $panel=1
    if ($code -notin @(0,4)) { $panel=Invoke-LoginStep 5 $script:Node @($selector,"$Port",'--panel') }
    if ($panel -eq 0 -or $code -in @(0,4)) {
      if ($List) {
        $read=Invoke-LoginStep 25 $script:Node @($selector,"$Port",'--list',(Join-Path $Workspace 'wechat-accounts.json'))
        return ($read -eq 0)
      }
      if ($inBatch -and -not $script:LogoutAttempted) { Write-Log "保留当前登录，正在切换视频号：$Nick" }
      else { Write-Log "正在切换视频号：$Nick" }
      $script:LoginDeadline=[datetime]::UtcNow.AddSeconds(45)
      $choice=Invoke-LoginStep 22 $script:Node @($selector,"$Port",$Nick)
      if ($choice -eq 5 -and $code -eq 4 -and $inBatch -and -not $script:LogoutAttempted -and -not $attemptedDirect) {
        Write-Log "当前登录内未找到目标，正在重新核对视频号：$Nick" 'WARN'
        $attemptedDirect=$true
        continue
      }
      # 批量没有点击就不等待切换。页面异常、同名、角色冲突均不能触发退出或重启。
      if ($choice -ne 0 -and ($choice -ne 5 -or $inBatch)) {
        if ($choice -eq 5) { Write-Log "重新选号仍未找到目标，请核对账号名称及权限：$Nick" 'ERROR' }
        else { Write-Log "视频号选号未完成，已停止：$Nick（code=$choice）" 'ERROR' }
        $script:SwitchFailed=$true
        return $false
      }
      $attemptedDirect=$true
      $selected=$true
      $verifyUntil=[datetime]::UtcNow
      if ($choice -eq 0) { $verifyUntil=$verifyUntil.AddSeconds(8) }
      # 等身份接口更新，期间不重复点击。
      continue
    } elseif ($code -eq 3 -and -not $requested -and -not $script:UseQrOnly) {
      if ($script:TotalLoginTriggers -ge $script:MaxLoginTriggers) {
        Write-Log "已达到单次最多 $($script:MaxLoginTriggers) 次登录尝试上限，停止重试以防触发平台风控" 'ERROR'
        return $false
      }
      $script:TotalLoginTriggers++
      $triggerArgs=@((Join-Path $ToolsRoot 'trigger-quick-port.mjs'),"$Port")
      if ($triggerAttempts -eq 1) { $triggerArgs += '--refresh' }
      $triggerAttempts++
      $trigger=Invoke-LoginStep 12 $script:Node $triggerArgs
      if ($trigger -eq 0) { $requested=$true; $state='已发起微信快捷登录，等待授权窗口' }
      else { $state='尚未点击快捷登录，继续检查登录页' }
    } elseif ($requested -and -not $authorized) {
      # 授权点击脚本首次运行要编译原生调用（之后走缓存 DLL），5 秒常被超时打断，放宽到 12 秒；
      # 显式使用系统 Windows PowerShell 5.1，避免在 pwsh/Codex 运行时下 $PSHOME\powershell.exe 报 ENOENT。
      # 注意：点完微信快捷登录后 auth-check 可能因页面等待本地微信授权而超时，不能要求 $code -eq 3 才点允许。
      $ui=Invoke-LoginStep 12 $script:WinPS @('-NoProfile','-ExecutionPolicy','Bypass','-File',(Join-Path $ScriptRoot 'confirm-wechat.ps1'))
      if ($ui -eq 0) { $authorized=$true; $authorizedAt=[datetime]::UtcNow; $state='已确认授权，等待微信返回' }
      else { $confirmMisses++; $state='等待微信授权：若微信未提供可识别的授权控件，请点击微信授权窗口的允许' }
    } elseif ($authorized -and $code -eq 3 -and -not $retriggered -and $authorizedAt -and (([datetime]::UtcNow - $authorizedAt).TotalSeconds -ge 12)) {
      # 「点了允许但平台没给身份」：很可能是点错了（点到拒绝/空白，弹窗同样会关闭）。
      # 不干等超时，清掉弹窗后重新发起一次快捷登录。
      $retriggered=$true
      $n2 = Clear-WeChatAuthDialogs
      Write-Log ("点击授权后 12 秒平台仍未返回身份（已清理 $n2 个弹窗），重新发起一次微信快捷登录") 'WARN'
      $authorized=$false; $requested=$false; $authorizedAt=$null
      $state='重新发起快捷登录'
    } else { $state='等待平台返回身份或显示账号列表' }
    $elapsed=([datetime]::UtcNow-$loginStart).TotalSeconds
    if ($authorizedAt) { $authorizedFor=([datetime]::UtcNow-$authorizedAt).TotalSeconds } else { $authorizedFor=0 }
    $decision = Get-LoginDecision $elapsed $requested $authorized $authorizedFor $confirmGrace
    if ($decision -eq 'fail-no-entry') {
      if (-not $script:EntryRetried) {
        # 页面回落成二维码登录（本地网络权限没授予时的典型表现）时，补一次权限再刷新重试
        $script:EntryRetried = $true
        Write-Log '登录页没有出现「微信快捷登录」入口（常见原因：本地网络权限未授予，页面回落成扫码登录），补授权限后重试一次' 'WARN'
        $null = Invoke-LoginStep 8 $script:Node @((Join-Path $ScriptRoot 'permission-watch.mjs'), "$Port", '--once')
        $refreshTrigger = Invoke-LoginStep 12 $script:Node @((Join-Path $ToolsRoot 'trigger-quick-port.mjs'), "$Port", '--refresh')
        if ($refreshTrigger -eq 0) { $requested = $true; $state = '已发起微信快捷登录，等待授权窗口' }
        $script:LoginDeadline = [datetime]::UtcNow.AddSeconds(35)
        continue
      }
      Write-Log '登录页没有出现「微信快捷登录」入口，先重启浏览器再试一次' 'ERROR'; return $false
    }
    if ($decision -eq 'grace') {
      Write-Log ("微信授权窗口没有出现或无法识别（已等 $([int]$elapsed) 秒）：请手动点「允许」，脚本继续等 25 秒") 'WARN'
      $confirmGrace = $true
      $script:LoginDeadline=[datetime]::UtcNow.AddSeconds(25)
    }
    if ($decision -eq 'fail-slow-identity') {
      Write-Log '微信已授权但平台没有返回身份，重启浏览器再试一次' 'ERROR'; return $false
    }
    if ($state -ne $lastState) { Write-Log $state; $lastState=$state }
    if (([datetime]::UtcNow-$lastProgress).TotalSeconds -ge 8) {
      $lastProgress=[datetime]::UtcNow
      Write-Log ("登录等待中 $([int]$elapsed) 秒（$state）")
    }
    Start-Sleep -Milliseconds 700
  }
  if ($selected) {
    $script:SwitchFailed=$true
    Write-Log "视频号换号未确认，已停止：$Nick" 'ERROR'
    return $false
  }
  $waited=[int](([datetime]::UtcNow-$loginStart).TotalSeconds)
  Write-Log "登录等待已超时（$($waited) 秒），最后状态：$lastState；如需人工介入，请在微信窗口点「允许」后重跑" 'ERROR'
  return $false
}
function Login-Account([string]$Nick) { return Invoke-LoginAttempts $Nick }
function Test-ReusedAccount([string]$Nick) {
  if (-not $script:ReusedBrowser) { return $false }
  # 同一账号直接复核网页身份，避免每一条都唤起桌面微信、清理授权弹窗。
  $script:LoginDeadline = [datetime]::UtcNow.AddSeconds(8)
  $code = Invoke-LoginStep 6 $script:Node @((Join-Path $ScriptRoot 'auth-check.mjs'),"$($script:Port)",$Nick)
  if ($code -ne 0) { return $false }
  Write-Log "已复用登录，目标账号身份已确认：$Nick"
  return $true
}
function Switch-OrLogout {
  # 下一个任务核对身份，只有账号不一致时才退出当前视频号助手。
  if ($SwitchInSession) {
    if ($KeepBrowser -or $script:ReusedBrowser) { return }
    Write-Log '保留视频号登录态，下次账号不符时退出重登'
    Write-WeChatCheck '换账号后'
    return
  }
  $logoutCode = Invoke-Node @((Join-Path $ToolsRoot 'logout-flow.mjs'), "$($script:Port)") $SkillRoot
  Start-Sleep -Seconds 2
  Reset-BrowserSession $logoutCode
  Write-WeChatCheck '换账号后'
}
function Login-AccountWithRetry([string]$Nick) {
  $script:SwitchFailed=$false
  $script:LogoutAttempted=$false
  if (Login-Account $Nick) { return $true }
  if ($script:SwitchFailed -or $script:LogoutAttempted -or $script:ReusedBrowser) { return $false }
  if ($script:TotalLoginTriggers -ge $script:MaxLoginTriggers) {
    Write-Log "已达到单次最多 $($script:MaxLoginTriggers) 次登录尝试上限，不再重启重试：$Nick" 'ERROR'
    return $false
  }
  Write-Log "首次登录未完成，重启调试浏览器后重试一次：$Nick" 'WARN'
  if (-not $KeepBrowser) {
    try { Close-Browser } catch {}
    Start-Sleep -Seconds 1
    Start-Browser
    Start-Sleep -Seconds 2
  }
  return (Login-Account $Nick)
}
function Collect-Account([string]$Nick) {
  $collector = Join-Path $ScriptRoot 'collect-data.mjs'
  if (-not (Test-Path -LiteralPath $collector)) { Write-Log "采集脚本不存在：$collector" 'WARN'; return $false }
  Write-Log "采集视频数据：$Nick"
  $collectorArgs = @($collector, "$($script:Port)", $Nick)
  if ($CollectOnly) { $collectorArgs += '--insights' }
  $code = Invoke-Node $collectorArgs $Workspace
  if ($code -eq 0) { Write-Log "采集完成：$Nick"; return $true }
  Write-Log "采集失败（code=$code），可稍后单独补采" 'WARN'
  return $false
}

function Build-Dashboard {
  Write-Log '重建看板数据（build-data）…'
  $c1 = Invoke-Node @((Join-Path $Workspace '视频号复盘\build-data.mjs')) $Workspace
  if ($c1 -ne 0) { Write-Log 'build-data 失败' 'ERROR'; $script:ExitCode = 5; return }
  Write-Log '生成单文件版（build-single）…'
  $c2 = Invoke-Node @((Join-Path $Workspace '可视化看板\build-single.mjs')) (Join-Path $Workspace '可视化看板')
  if ($c2 -ne 0) { Write-Log 'build-single 失败' 'ERROR'; $script:ExitCode = 5; return }
  Write-Log '看板已更新（媒体工作台-单文件版.html）'
}

function Ensure-DashboardServer {
  $url = Get-PortableDashboardUrl $Workspace
  if ($OpenDashboard) { Start-Process $url }
}

# ================= 启动 =================
Write-Log '========== 媒体工作台 · 自动发布 / 采集 =========='
if (-not $CollectOnly) {
  $strategyText = '同账号首条直接发表，其后逐条在微信预约，相邻间隔 1 小时'
  if ($Mode -eq 'draft') { $strategyText = '仅存草稿（全部存草稿，不发表）' }
  elseif ($AllPublish) { $strategyText = '全部直接发表（不使用定时）' }
  Write-Log ("发布策略：{0}（文案里写了「定时：」的视频按指定时间定时）" -f $strategyText)
}
if ($SwitchInSession) { Write-Log '逐条核对发布身份，批量任务优先在当前登录中切换运营者' }
Write-Log "日志文件：$($script:LogFile)"

try {
  if ($TestBrowser) {
    if (-not $script:Node) { throw '找不到 Node 运行时' }
    Start-Browser
    Start-Sleep -Seconds 2
    Close-Browser
    Write-Log '浏览器启动测试完成（未登录、未上传、未发布）'
    exit 0
  }
  if ($ReadAccounts) {
    try {
      Ensure-WeChat
      Start-Browser
      $code = if (Invoke-LoginAttempts '' -List) { 0 } else { 3 }
    } finally { Close-Browser }
    exit $code
  }
  if ($OpenCreateOnly) {
    $targetNick = ($Accounts -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ } | Select-Object -First 1)
    if (-not $targetNick) { throw 'OpenCreateOnly 模式需要指定 -Accounts "目标账号昵称"' }
    try {
      Ensure-WeChat
      Start-Browser
      if (-not (Assert-WeChatReady $targetNick)) { exit 3 }
      if (-not (Login-AccountWithRetry $targetNick)) {
        Write-Log "登录/选号失败：$targetNick" 'ERROR'
        exit 3
      }
      $shotOut = Join-Path $LogDir ('create-check-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.png')
      $checkCode = Invoke-Node @((Join-Path $ScriptRoot 'open-create-check.mjs'), "$($script:Port)", $targetNick, $shotOut) $SkillRoot
      if ($checkCode -ne 0) {
        Write-Log "未能进入发表视频页（code=$checkCode）" 'ERROR'
        exit $checkCode
      }
      Write-Log "只读进入发表视频页测试成功（未上传、未发表），截图：$shotOut"
      exit 0
    } finally { Close-Browser }
  }
  Ensure-Path $ToolsRoot '发布 skill 工具目录'
  foreach ($tool in @('select-account.mjs', 'logout-flow.mjs', 'trigger-quick-port.mjs')) {
    Ensure-Path (Join-Path $ToolsRoot $tool) "工具 $tool"
  }
  if (-not $script:Node) { throw '找不到 node（PATH、DSH 自带 node.cmd 都不可用）' }
  Write-Log "Node 运行时：$($script:Node)"
  $script:Ffprobe = Find-Ffprobe
  if (-not $script:Ffprobe -and -not $CollectOnly) { Write-Log '未找到 ffprobe，横屏视频可能按竖屏处理；可用 -Ffprobe 指定路径' 'WARN' }

  if ($StartDSH) { Write-Log '便携版不需要 DSH。' }

  $plan = @()
  if ($CollectOnly) {
    if ($Accounts) {
      $names = $Accounts -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ }
      foreach ($n in $names) { $plan += [pscustomobject]@{ Name = $n; Dir = ''; Videos = @() } }
    } elseif ($BatchRoot) {
      Ensure-Path $BatchRoot '素材批次目录'
      $plan = Get-AccountPlan $BatchRoot
    } else {
      throw '采集模式需要 -Accounts "账号A,账号B" 或 -BatchRoot'
    }
  } else {
    if (-not $BatchRoot) { throw '发布模式需要 -BatchRoot（素材批次目录）' }
    Ensure-Path $BatchRoot '素材批次目录'
    $plan = Get-AccountPlan $BatchRoot
    if ($plan.Count -eq 0) { throw '批次目录里没有可发布的视频（每个账号目录下需要有 mp4）' }
    $titleLike = @($plan | Where-Object { $_.Name.Length -gt 22 -or $_.Name -match '[?？!！,，。;；]' })
    if ($plan.Count -gt 0 -and $titleLike.Count -eq $plan.Count) {
      throw ('识别到的“账号”名称像视频标题：你可能选到了某个账号的文件夹，而不是批次根目录。请选择包含各账号文件夹的上一级目录。当前识别到：' + $plan[0].Name)
    }
    if ($titleLike.Count -gt 0) {
      Write-Log "部分账号名像视频标题，请确认目录层级是否正确：$($titleLike[0].Name)" 'WARN'
    }
    # 用本机已接入账号校验目录层级，避免把“账号文件夹”或“视频标题文件夹”当批次根目录
    $knownNames = @(Get-KnownAccountNames)
    $rootLeaf = (Split-Path $BatchRoot -Leaf) -replace '^\d+_', ''
    if ($knownNames.Count -gt 0 -and ($knownNames -contains $rootLeaf)) {
      throw ('你选中的是账号文件夹「' + $rootLeaf + '」，请选择它的上一级批次目录（包含各账号文件夹的目录）。')
    }
    if ($knownNames.Count -gt 0 -and -not $OnlyAccounts) {
      $matched = @($plan | Where-Object { $knownNames -contains $_.Name })
      if ($matched.Count -eq 0) {
        throw ('识别到的账号都不在本机已接入账号里：可能选错了目录层级。请选择包含各账号文件夹的批次根目录；如果是新账号，请先在控制台点「刷新微信账号」。当前识别到：' + $plan[0].Name)
      }
    }
  }

  if ($OnlyAccounts) {
    $names = @($OnlyAccounts -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    $plan = @($plan | Where-Object { $names -contains $_.Name })
    if ($plan.Count -eq 0) { throw "按选择过滤后没有账号：$OnlyAccounts" }
    Write-Log ("仅处理选择的账号：" + ((@($plan | ForEach-Object { $_.Name })) -join '、'))
  }

  $copySchedules = @{}
  Write-Log '================ 执行计划 ================'
  foreach ($acct in $plan) {
    if ($CollectOnly) { Write-Log ("账号：{0}（只采集数据）" -f $acct.Name); continue }
    Write-Log ("账号：{0}" -f $acct.Name)
    $i = 0
    $previousTime = Get-Date
    foreach ($vdir in $acct.Videos) {
      $i++
      $files = @(Get-ChildItem -LiteralPath $vdir -File -Filter '*.mp4')
      if ($files.Count -ne 1) { throw "每个视频目录必须恰好包含一个 MP4，当前 $($files.Count) 个：$vdir" }
      $mp4 = $files[0]
      $copyCheck = Invoke-Node @((Join-Path $ScriptRoot 'read-copy.mjs'), $vdir) $ScriptRoot
      if ($copyCheck -ne 0) { throw "发布文案预检失败：$vdir，请查看上方正文提示" }
      $copySchedules[$vdir] = $script:CopySchedule
      if (-not $DryRun) {
        $coverCheck = Invoke-Node @((Join-Path $ScriptRoot 'check-covers.mjs'), $vdir, $script:Ffprobe) $ScriptRoot
        if ($coverCheck -ne 0) { throw "封面预检失败：$vdir，3:4 竖封面必填，4:3 横封面可选" }
      }
      $targetTime = Get-WeChatPublishTime $i $previousTime $copySchedules[$vdir] ([bool]$AllPublish) ($Mode -eq 'draft')
      $modeText = '直接发表'
      if ($targetTime) {
        $modeText = '微信定时发表 ' + $targetTime.ToString('yyyy-MM-dd HH:mm')
        $previousTime = $targetTime
      }
      if ($Mode -eq 'draft') { $modeText = '保存草稿' }
      Write-Log ("  [{0}] {1}  {2}" -f $i, $mp4.Name, $modeText)
    }
  }
  Write-Log '=========================================='

  if ($DryRun) {
    Write-Log 'DryRun：只打印计划，不登录、不发布、不采集。'
    # 既然不真跑，就把能静态检查的都查一遍，让“预览”更有意义
    Write-Log '---------------- 预览自检 ----------------'
    $previewIssues = 0
    try {
      $sess = Get-WeChatSession
      switch ($sess.State) {
        'ready' {
          if ($sess.Iconic) { Write-Log '微信：已登录，但窗口最小化（实际跑批前建议恢复窗口）' 'WARN' }
          else { Write-Log '微信：已登录' }
        }
        'not-logged-in' { Write-Log '微信：停在登录界面，实际跑批会失败' 'WARN'; $previewIssues++ }
        'no-process' { Write-Log '微信：未运行，实际跑批会失败' 'WARN'; $previewIssues++ }
        default { Write-Log '微信：状态未知（未检测到主窗口）' 'WARN'; $previewIssues++ }
      }
    } catch { Write-Log ("微信状态检查失败：{0}" -f $_.Exception.Message) 'WARN' }

    foreach ($acct in $plan) {
      foreach ($vdir in $acct.Videos) {
        $mp4 = @(Get-ChildItem -LiteralPath $vdir -File -Filter '*.mp4' | Select-Object -First 1)
        $name = Split-Path $vdir -Leaf
        if ($mp4.Count -eq 0) { Write-Log ("[{0}] 找不到 mp4：{1}" -f $acct.Name, $name) 'ERROR'; $previewIssues++; continue }
        $file = $mp4[0].FullName
        $videoCheck = Invoke-Node @((Join-Path $ScriptRoot 'check-video.mjs'), $file, $script:Ffprobe) $ScriptRoot
        if ($videoCheck -ne 0) {
          Write-Log ("[{0}] {1}：视频检查失败" -f $acct.Name, $name) 'ERROR'
          $previewIssues++
        }
        $coverCheck = Invoke-Node @((Join-Path $ScriptRoot 'check-covers.mjs'), $vdir, $script:Ffprobe) $ScriptRoot
        if ($coverCheck -ne 0) { Write-Log ("[{0}] {1}：封面校验失败" -f $acct.Name, $name) 'ERROR'; $previewIssues++ }
      }
    }
    Write-Log '---------------- 预览自检结束 ----------------'
    if ($previewIssues -gt 0) {
      Write-Log ("预览自检发现 {0} 个问题；这些在真正跑批时会导致失败，建议先处理" -f $previewIssues) 'ERROR'
      $script:ExitCode = 1
    } else {
      Write-Log '预览自检通过：微信状态、视频可解析性、封面文件、发布正文都没问题（正文见上方「发布正文」）'
      $script:ExitCode = 0
    }
  } else {
    if (-not $Yes) {
      $answer = Read-Host '确认开始执行？输入 YES 继续，其他任意内容取消'
      if ($answer -ne 'YES') { Write-Log '用户取消'; $script:ExitCode = 0; if (-not $NoPause) { Read-Host '按回车退出' }; exit 0 }
    }

    Ensure-WeChat
    if (-not $CollectOnly) {
      Start-Browser
      foreach ($acct in $plan) {
        Write-Log ("================ 账号：{0} ================" -f $acct.Name)
        $verified = Test-ReusedAccount $acct.Name
        if (-not $verified -and -not (Assert-WeChatReady $acct.Name)) {
          $script:AccountResults += [pscustomobject]@{ name = $acct.Name; status = 'failed'; reason = '微信未就绪（未登录/未运行）' }
          $script:ExitCode = 3
          continue
        }
        if (-not $verified -and -not (Login-AccountWithRetry $acct.Name)) {
          Write-Log "登录/选号失败，跳过账号：$($acct.Name)" 'ERROR'
          $script:AccountResults += [pscustomobject]@{ name = $acct.Name; status = 'failed'; reason = '登录/选号失败' }
          $script:ExitCode = 3
          continue
        }
        $i = 0
        $acctOk = $true
        $previousTime = Get-Date
        $failReason = ''
        foreach ($vdir in $acct.Videos) {
          $i++
          $mp4 = Get-ChildItem -LiteralPath $vdir -File -Filter '*.mp4' | Select-Object -First 1
          if (-not $mp4) { Write-Log "找不到 mp4：$vdir" 'ERROR'; $script:ExitCode = 2; $acctOk = $false; $failReason = '找不到 mp4'; break }
          $landscape = Get-Landscape $mp4.FullName
          $targetTime = Get-WeChatPublishTime $i $previousTime $copySchedules[$vdir] ([bool]$AllPublish) ($Mode -eq 'draft')
          if ($Mode -eq 'draft') {
            $args = @((Join-Path $ScriptRoot 'publish-video.mjs'), "$($script:Port)", $acct.Name, $vdir, 'draft')
            if ($landscape) { $args += '--landscape' }
            if ($NoOriginal) { $args += '--no-original' }
          } else {
            $pubMode = 'publish'
            if ($targetTime) { $pubMode = 'sched' }
            $args = @((Join-Path $ScriptRoot 'publish-video.mjs'), "$($script:Port)", $acct.Name, $vdir, $pubMode)
            if ($targetTime) {
              $args += '--native-at-ms=' + ([DateTimeOffset]$targetTime).ToUnixTimeMilliseconds()
              Write-Log ('视频号预约时间：' + $targetTime.ToString('yyyy-MM-dd HH:mm'))
            }
            if ($landscape) { $args += '--landscape' }
            if ($NoOriginal) { $args += '--no-original' }
          }
          Write-Log ("发表第 {0} 条：{1}（landscape={2}）" -f $i, $mp4.Name, $landscape)
          if ($script:Ffprobe) { $args += '--ffprobe=' + $script:Ffprobe }
          if ($script:ProfileDir -and -not $script:RequestedPort) { $args += '--window-profile=' + $script:ProfileDir }
          $code = Invoke-Node $args $SkillRoot
          if ($targetTime) { $previousTime = $targetTime } else { $previousTime = Get-Date }
          if ($code -eq 20) { Write-Log "第 $i 条已发布或已安排定时发表，跳过"; continue }
          if ($code -ne 0) {
            $why = $script:LastFailReason
            if (-not $why) { $why = "code=$code" }
            Write-Log "发表失败（code=$code）：$why；停止该账号后续操作，避免错发" 'ERROR'
            $script:ExitCode = 2
            $acctOk = $false
            $failReason = "第 $i 条（$($mp4.Name)）：$why"
            break
          }
          Write-Log "第 $i 条发表流程完成"
          Start-Sleep -Seconds 1
        }
        $collectOk = $true
        if ($acctOk -and -not $SkipCollect) { $collectOk = Collect-Account $acct.Name }
        if (-not $acctOk) {
          $script:AccountResults += [pscustomobject]@{ name = $acct.Name; status = 'failed'; reason = $failReason }
        } elseif (-not $collectOk) {
          $script:AccountResults += [pscustomobject]@{ name = $acct.Name; status = 'partial'; reason = '发布成功但数据采集失败' }
          if ($script:ExitCode -eq 0) { $script:ExitCode = 4 }
        } else {
          $script:AccountResults += [pscustomobject]@{ name = $acct.Name; status = 'success'; reason = '' }
        }
        if ($acctOk) { Write-Log "账号执行结束：$($acct.Name)" }
        else { Write-Log "账号任务失败：$($acct.Name)" 'ERROR' }
        Switch-OrLogout
      }
    } else {
      Start-Browser
      foreach ($acct in $plan) {
        Write-Log ("================ 只采集：{0} ================" -f $acct.Name)
        if (-not (Assert-WeChatReady $acct.Name)) {
          $script:AccountResults += [pscustomobject]@{ name = $acct.Name; status = 'failed'; reason = '微信未就绪（未登录/未运行）' }
          $script:ExitCode = 3
          continue
        }
        if (-not (Login-AccountWithRetry $acct.Name)) {
          Write-Log "登录失败，跳过：$($acct.Name)" 'ERROR'
          $script:AccountResults += [pscustomobject]@{ name = $acct.Name; status = 'failed'; reason = '登录/选号失败' }
          $script:ExitCode = 3
          continue
        }
        $collectOk = Collect-Account $acct.Name
        if ($collectOk) {
          $script:AccountResults += [pscustomobject]@{ name = $acct.Name; status = 'success'; reason = '' }
        } else {
          $script:AccountResults += [pscustomobject]@{ name = $acct.Name; status = 'partial'; reason = '数据采集失败' }
          if ($script:ExitCode -eq 0) { $script:ExitCode = 4 }
        }
        Write-Log "账号完成：$($acct.Name)"
        Switch-OrLogout
      }
    }

    Close-Browser
    Build-Dashboard
    Ensure-DashboardServer
    Write-Log "========== 完成：退出码 $($script:ExitCode) =========="
  }
} catch {
  Write-Log "执行中止：$($_.Exception.Message)" 'ERROR'
  $script:ExceptionMessage = $_.Exception.Message
  $script:ExitCode = 1
}

# ================= 结果汇总 =================
$successCount = @($script:AccountResults | Where-Object { $_.status -eq 'success' }).Count
$partialCount = @($script:AccountResults | Where-Object { $_.status -eq 'partial' }).Count
$failedItems = @($script:AccountResults | Where-Object { $_.status -eq 'failed' })
$failedCount = $failedItems.Count
$modeName = $Mode
if ($AllPublish -and $Mode -eq 'publish') { $modeName = 'publish-all' }
if ($CollectOnly) { $modeName = 'collect' }

if ($DryRun) {
  if ($script:ExitCode -eq 0) { Write-Log ("SUMMARY: 预览完成，计划 {0} 个账号（未发布/未采集）" -f @($plan).Count) }
  else { Write-Log 'SUMMARY: 预览失败（未发布/未采集），请查看错误原因' 'ERROR' }
  $resultOk = [bool]($script:ExitCode -eq 0)
} else {
  $resultOk = ($script:ExitCode -eq 0 -and $failedCount -eq 0 -and $partialCount -eq 0)
  Write-Log ("SUMMARY: 成功 {0}，部分完成 {1}，失败 {2}" -f $successCount, $partialCount, $failedCount)
}

$resultObj = [pscustomobject]@{
  ok = $resultOk
  dryrun = [bool]$DryRun
  mode = $modeName
  planned = @($plan).Count
  total = @($script:AccountResults).Count
  success = $successCount
  partial = $partialCount
  failed = @($failedItems | ForEach-Object { [pscustomobject]@{ name = $_.name; reason = $_.reason } })
  accounts = @($script:AccountResults | ForEach-Object { [pscustomobject]@{ name = $_.name; status = $_.status; reason = $_.reason } })
  error = $script:ExceptionMessage
}
Write-Log ('RESULT_JSON: ' + ($resultObj | ConvertTo-Json -Compress -Depth 6))
if (-not $resultOk -and $script:ExitCode -eq 0) { $script:ExitCode = 4 }

# 收尾：关闭视频号助手调试窗口（-KeepBrowser 可保留）
Close-Browser

if (-not $NoPause -and -not $DryRun) { Read-Host '按回车退出' | Out-Null }
exit $script:ExitCode




