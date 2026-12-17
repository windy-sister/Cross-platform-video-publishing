$ErrorActionPreference='Stop'
# Add-Type 偶发 Win32Exception（编译器进程被杀/杀软占用临时文件/上一轮被超时打断），
# 这里重试两次；仍失败就只输出 DIAG 并放弃本轮，避免整次登录被判失败却没有任何线索。
function Invoke-WithRetry([scriptblock]$Block,[int]$Times=2) {
  $last=$null
  for ($i=0; $i -lt $Times; $i++) {
    try { & $Block; return $true } catch { $last=$_; Start-Sleep -Milliseconds 250 }
  }
  Write-Output ('DIAG Add-Type 失败: ' + $last.Exception.Message)
  return $false
}
# 原生调用编译一次后缓存成 DLL（runtime\cache），之后每次直接加载：
# 以前每轮都现场调用 csc 编译两段 C#，常常 2~4 秒，加上 5 秒超时容易被打断。
function Add-CachedType([string]$Namespace, [string]$Name, [string]$Members, [string[]]$Refs = @()) {
  $full = "$Namespace.$Name"
  if ($full -as [type]) { return }
  $sha = [Security.Cryptography.SHA1]::Create()
  $hash = ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($Members + ($Refs -join ','))))).Replace('-', '').Substring(0, 12)
  $cacheDir = Join-Path $PSScriptRoot 'runtime\cache'
  $dll = Join-Path $cacheDir ("$full-$hash.dll")
  if (Test-Path -LiteralPath $dll) {
    try { Add-Type -Path $dll -ErrorAction Stop; if ($full -as [type]) { return } } catch {}
  }
  try {
    New-Item -ItemType Directory -Force -Path $cacheDir | Out-Null
    $tmp = $dll + '.' + $PID + '.tmp.dll'
    $p = @{ Namespace = $Namespace; Name = $Name; MemberDefinition = $Members; OutputAssembly = $tmp; OutputType = 'Library'; ErrorAction = 'Stop' }
    if ($Refs.Count) { $p.ReferencedAssemblies = $Refs }
    Add-Type @p
    if (-not (Test-Path -LiteralPath $dll)) { Move-Item -LiteralPath $tmp -Destination $dll -Force -ErrorAction SilentlyContinue }
    if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }
    if (-not ($full -as [type])) { Add-Type -Path $dll -ErrorAction Stop }
    if ($full -as [type]) { return }
  } catch {}
  # 缓存不可用（目录只读/杀软拦截写 DLL）时退回内存编译
  $p = @{ Namespace = $Namespace; Name = $Name; MemberDefinition = $Members; ErrorAction = 'Stop' }
  if ($Refs.Count) { $p.ReferencedAssemblies = $Refs }
  Add-Type @p
}
$uiaOk = Invoke-WithRetry { Add-Type -AssemblyName UIAutomationClient; Add-Type -AssemblyName System.Drawing,WindowsBase }
$winOk = Invoke-WithRetry {
  Add-CachedType 'Local' 'Win' @"
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr h,out int pid);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h,out System.Drawing.Rectangle r);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern void mouse_event(int flags,int x,int y,int data,IntPtr extra);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
"@ @('System.Drawing')
}
if (-not $uiaOk) { Write-Output 'DIAG 未点击授权窗: UIA 程序集加载失败'; exit 2 }
# $winOk 只影响坐标点击兜底和 DPI 设置；主路径用 UIA InvokePattern，不需要编译 C#。
# 新设备上杀软拦截 PowerShell 编译是常见情况，这里不能因此放弃。
if ($winOk) { [void][Local.Win]::SetProcessDPIAware() }
$desktop=[Windows.Automation.AutomationElement]::RootElement
$windows=$desktop.FindAll([Windows.Automation.TreeScope]::Children,[Windows.Automation.Condition]::TrueCondition)
$script:Seen=@()
$script:DiagSaved=$false
$script:DiagClass=''
$script:DiagProcName=''
$script:WeChatHandles=New-Object System.Collections.Generic.List[System.IntPtr]
$script:WeChatSizes=@{}
$script:LastClickInfo=''
foreach ($window in $windows) {
  try {
    $owner=Get-Process -Id $window.Current.ProcessId -ErrorAction Stop
    if ($owner.ProcessName -notmatch '^(Weixin|WeChat)') { continue }
    # 收集微信所有顶层窗口句柄：新版微信的授权窗是 Qt 渲染的独立小窗，
    # 既不在 MainWindowHandle 里，也可能不是前台窗口，OCR 兜底必须遍历到它。
    $hw=[IntPtr]$window.Current.NativeWindowHandle
    if ($hw -ne [IntPtr]::Zero -and -not $script:WeChatHandles.Contains($hw)) { $script:WeChatHandles.Add($hw) }
    $rc=$null
    try {
      $rc=$window.Current.BoundingRectangle
      if (-not ([double]::IsNaN($rc.Width) -or [double]::IsInfinity($rc.Width))) { $script:WeChatSizes["$hw"]=@([double]$rc.Width,[double]$rc.Height) }
    } catch {}
    # 主窗口控件极多，遍历全部子元素很慢；授权窗是小浮窗（或 FastLogin 类名），大窗口直接跳过
    $isFastLoginCls = ($window.Current.ClassName -like '*FastLogin*')
    if (-not $isFastLoginCls) {
      if ($window.Current.ClassName -like '*MainWindow*') { continue }
      if (-not ([double]::IsNaN($rc.Width) -or [double]::IsInfinity($rc.Width)) -and ($rc.Width -ge 1300 -or $rc.Height -ge 900)) { continue }
    }
    $elements=$window.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)
    $names=@($window.Current.Name)
    $buttons=@()
    foreach ($element in $elements) {
      if ($element.Current.IsOffscreen) { continue }
      $names+=$element.Current.Name
      if ($element.Current.Name -eq '允许' -and $element.Current.IsEnabled -and $element.Current.ControlType -eq [Windows.Automation.ControlType]::Button) { $buttons+=$element }
    }
    $hint=($names -join ' ')
    # 微信 4.x 的快捷登录确认窗类是 mmui::FastLoginConfrimWindow；类名命中即认为是授权窗，
    # 不再死抠“视频号创作平台”这几个字（微信改文案/改入口后原判据会永久失配）。
    $isFastLogin = ($window.Current.ClassName -like '*FastLogin*')
    if (-not $isFastLogin -and $hint -notmatch '视频号(创作平台|助手)') { continue }
    if ($buttons.Count -ne 1) {
      $short=if ($hint.Length -gt 60) { $hint.Substring(0,60) } else { $hint }
      $script:Seen += ("name='{0}' class={1} offscreen={2} allowButtons={3} text={4}" -f $window.Current.Name,$window.Current.ClassName,$window.Current.IsOffscreen,$buttons.Count,$short)
      continue
    }
    if ($window.Current.IsOffscreen) {
      $short=if ($hint.Length -gt 60) { $hint.Substring(0,60) } else { $hint }
      $script:Seen += ("name='{0}' class={1} offscreen=True allowButtons=1 text={2}" -f $window.Current.Name,$window.Current.ClassName,$short)
      continue
    }
    # 依次尝试三种方式，且每一步都要“验证弹窗真的关了”才算成功。
    # 这条是上一版最大的坑：UIA InvokePattern 在某些设备上会正常返回但不真正点击，
    # 旧逻辑立刻 exit 0 报成功，于是永远回退不到坐标点击 → 表现为“点了允许但没反应”。
    $btn=$buttons[0]
    $clickedBy=''
    try {
      $invoke=$btn.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
      $invoke.Invoke()
      $clickedBy='InvokePattern'
    } catch {
      $script:Seen += ('InvokePattern 失败: ' + $_.Exception.Message)
    }
    if (-not $clickedBy) {
      try {
        $legacy=$btn.GetCurrentPattern([Windows.Automation.LegacyIAccessiblePattern]::Pattern)
        $legacy.DoDefaultAction()
        $clickedBy='LegacyIAccessible'
      } catch {
        $script:Seen += ('LegacyIAccessible 失败: ' + $_.Exception.Message)
      }
    }
    if ($clickedBy) {
      Start-Sleep -Milliseconds 350
      $stillOpen = $true
      if ($winOk) { $stillOpen = [Local.Win]::IsWindow($hw) }
      else { try { $null = $window.Current.Name } catch { $stillOpen = $false } }
      if (-not $stillOpen) {
        Write-Output ('已通过 UIA ' + $clickedBy + ' 确认微信授权')
        exit 0
      }
      $script:Seen += ($clickedBy + ' 调用后弹窗仍在，改用坐标点击')
    }
    # 坐标点击（原版就是这个做法）：命中测试过了再点；不过也照点一次，因为
    # 部分微信版本的允许按钮是自绘控件，命中测试会返回父容器。
    if (-not $winOk) { $script:Seen += '无可用的坐标点击能力'; continue }
    $rb=$btn.Current.BoundingRectangle
    $x=[int]($rb.X+$rb.Width/2); $y=[int]($rb.Y+$rb.Height/2)
    $hitOk=$false
    try {
      $point=New-Object Windows.Point $x,$y
      $hit=[Windows.Automation.AutomationElement]::FromPoint($point)
      if ($hit.Current.ProcessId -eq $owner.Id -and $hit.Current.Name -eq '允许') { $hitOk=$true }
    } catch {}
    [void][Local.Win]::SetCursorPos($x,$y)
    Start-Sleep -Milliseconds 60
    [Local.Win]::mouse_event(2,0,0,0,[IntPtr]::Zero)
    Start-Sleep -Milliseconds 70
    [Local.Win]::mouse_event(4,0,0,0,[IntPtr]::Zero)
    Start-Sleep -Milliseconds 300
    if (-not [Local.Win]::IsWindow($hw)) {
      $script:LastClickInfo = ('@' + $x + ',' + $y + '（UIA 按钮坐标，命中测试=' + $(if($hitOk){'通过'}else{'未通过'}) + '）')
      exit 0
    }
    $script:Seen += ('坐标点击后弹窗仍在 @' + $x + ',' + $y + ' 命中测试=' + $(if($hitOk){'通过'}else{'未通过'}) + ' 按钮=' + [int]$rb.Width + 'x' + [int]$rb.Height)
  } catch { continue }
}
# 某些微信版本没有公开按钮控件。对所有可见微信窗口做 OCR（前台优先），
# 识别请求方与唯一的「允许」文字后点击。
# 注意：前台窗口的进程可能已经退出，取进程名必须判空（直接 Get-Process 会抛异常，
# 配合 $ErrorActionPreference='Stop' 会让整个脚本失败，等于一次都不点）。
$ocrTypesOk = Invoke-WithRetry {
  Add-Type -AssemblyName System.Drawing,System.Runtime.WindowsRuntime,System.Windows.Forms
  Add-CachedType 'Local2' 'Win' @"
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern void mouse_event(int flags,int x,int y,int data,IntPtr extra);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int cx,int cy,uint flags);
"@
}
if (-not ($ocrTypesOk -and $winOk)) {
  # OCR 兜底依赖 [Local.Win] 的窗口句柄 API；编译不可用时跳过，不误报
  if ($script:Seen.Count -gt 0) { foreach ($s in $script:Seen) { Write-Output ('DIAG 未点击授权窗: ' + $s) } }
  else { Write-Output 'DIAG 未点击授权窗: UIA 未命中，且 OCR 兜底不可用（Add-Type 受限）' }
  exit 2
}
[void][Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
[void][Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
[void][Windows.Graphics.Imaging.SoftwareBitmap,Windows.Foundation,ContentType=WindowsRuntime]
[void][Windows.Media.Ocr.OcrResult,Windows.Foundation,ContentType=WindowsRuntime]
$ocr=[Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if (!$ocr) {exit 2}
$method=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {$_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'} | Select-Object -First 1
function AwaitResult($op,$type) { $task=$method.MakeGenericMethod($type).Invoke($null,@($op)); $task.Wait(); return $task.Result }
function Try-OcrAllow([IntPtr]$hw) {
  $ownerId=0
  [void][Local.Win]::GetWindowThreadProcessId($hw,[ref]$ownerId)
  $owner=Get-Process -Id $ownerId -ErrorAction SilentlyContinue
  if (-not $owner) { return $false }
  if ($owner.ProcessName -notmatch '^(Weixin|WeChat)') { return $false }
  $r=New-Object Drawing.Rectangle
  if (-not [Local.Win]::GetWindowRect($hw,[ref]$r)) { return $false }
  $w=$r.Width-$r.X; $h=$r.Height-$r.Y
  # 只做“别去截全屏/主窗口”的粗筛；真正的判定放在 OCR 之后。
  # 不同设备 DPI 不同，授权弹窗可能是 562x401，也可能 800x600、1100x800，
  # 所以上限放宽到 1600x1200，主窗口靠后面的 OCR 文字判定排除。
  if ($w -lt 200 -or $w -gt 1600 -or $h -lt 120 -or $h -gt 1200) { return $false }
  # 必须先切到前台再截图：授权弹窗通常在浏览器后面，
  # 直接 CopyFromScreen 截到的是浏览器画面，OCR 永远找不到「允许」。
  $topMostSet=$false
  if ([Local2.Win]::GetForegroundWindow() -ne $hw) {
    [void][Local2.Win]::SetForegroundWindow($hw)
    Start-Sleep -Milliseconds 200
    if ([Local2.Win]::GetForegroundWindow() -ne $hw) {
      # 前台锁抢不过时用 TOPMOST 兜底
      [void][Local2.Win]::SetWindowPos($hw,[IntPtr](-1),0,0,0,0,0x0043) # HWND_TOPMOST, NOSIZE|NOMOVE|SHOWWINDOW
      $topMostSet=$true
      Start-Sleep -Milliseconds 200
      [void][Local2.Win]::SetForegroundWindow($hw)
      Start-Sleep -Milliseconds 150
    }
    # 切前台后窗口位置可能变化，重新取一次
    [void][Local.Win]::GetWindowRect($hw,[ref]$r)
    $w=$r.Width-$r.X; $h=$r.Height-$r.Y
  }
  $bmp=New-Object Drawing.Bitmap $w,$h
  $g=[Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($r.X,$r.Y,0,0,$bmp.Size)
  $g.Dispose()
  # 先按“微信绿”定位「允许」按钮：微信 4.2 的授权窗是 Qt 自绘，UIA 没有按钮控件，
  # 但那个绿色按钮的颜色是固定的 #07C160。按颜色找比 OCR/比例可靠得多
  # （实测别家设备弹窗只有 376x268，比例和 OCR 都会偏）。
  $greenCenter=$null
  try {
    $hits=New-Object System.Collections.Generic.List[object]
    $stepX=[Math]::Max(1,[int]($w/220)); $stepY=[Math]::Max(1,[int]($h/220))
    for ($yy=[int]($h*0.40); $yy -lt $h; $yy+=$stepY) {
      for ($xx=0; $xx -lt $w; $xx+=$stepX) {
        $c=$bmp.GetPixel($xx,$yy)
        if ([Math]::Abs($c.R-7) -le 50 -and [Math]::Abs($c.G-193) -le 50 -and [Math]::Abs($c.B-96) -le 50) {
          $hits.Add([pscustomobject]@{ X=$xx; Y=$yy })
        }
      }
    }
    if ($hits.Count -ge 20) {
      # 用 20px 网格聚类，取最密的一簇（按钮是整块纯色），避免把头像/其他绿点算进来
      $buckets=@{}
      foreach ($hp in $hits) {
        $k=('{0}_{1}' -f [int]($hp.X/20),[int]($hp.Y/20))
        if (-not $buckets.ContainsKey($k)) { $buckets[$k]=@() }
        $buckets[$k] += $hp
      }
      $best=$null; $bestCount=0
      foreach ($k in $buckets.Keys) { if (@($buckets[$k]).Count -gt $bestCount) { $bestCount=@($buckets[$k]).Count; $best=$buckets[$k] } }
      if ($best -and $bestCount -ge 20) {
        $bx=[int](($best | ForEach-Object { $_.X } | Measure-Object -Average).Average)
        $by=[int](($best | ForEach-Object { $_.Y } | Measure-Object -Average).Average)
        $cluster=@($hits | Where-Object { [Math]::Abs($_.X-$bx) -le 60 -and [Math]::Abs($_.Y-$by) -le 26 })
        if ($cluster.Count -ge 20) {
          $minX=($cluster | ForEach-Object { $_.X } | Measure-Object -Minimum).Minimum
          $maxX=($cluster | ForEach-Object { $_.X } | Measure-Object -Maximum).Maximum
          $minY=($cluster | ForEach-Object { $_.Y } | Measure-Object -Minimum).Minimum
          $maxY=($cluster | ForEach-Object { $_.Y } | Measure-Object -Maximum).Maximum
          $greenCenter=[pscustomobject]@{ X=[int](($minX+$maxX)/2); Y=[int](($minY+$maxY)/2); Count=$cluster.Count; W=($maxX-$minX); H=($maxY-$minY) }
        }
      }
    }
  } catch {}
  $m=New-Object IO.MemoryStream
  $bmp.Save($m,[Drawing.Imaging.ImageFormat]::Png);$bmp.Dispose();$m.Position=0
  try {
    $stream=[System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($m)
    $dec=AwaitResult ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $sb=AwaitResult ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result=AwaitResult ($ocr.RecognizeAsync($sb)) ([Windows.Media.Ocr.OcrResult])
  } finally { $m.Dispose() }
  # ---- 判定这是不是授权弹窗 ----
  $text=$result.Text -replace '\s',''
  $allowLines=@($result.Lines | Where-Object { ($_.Text -replace '\s','') -eq '允许' })
  $denyLines=@($result.Lines | Where-Object { ($_.Text -replace '\s','') -eq '拒绝' })
  $ocrExact = ($allowLines.Count -eq 1 -and $denyLines.Count -eq 1)
  $ocrNear = ($text -match '允许' -and $text -match '拒绝')
  # 没有 OCR 语言包时（文本为空）只能靠尺寸兜底：
  # 高 DPI 设备上弹窗可能 1000 宽，所以改成“比主窗口明显小”来判定，而不是死卡 900。
  $maxArea=0.0
  foreach ($k in $script:WeChatSizes.Keys) {
    $v=$script:WeChatSizes[$k]
    $a=[double]$v[0]*[double]$v[1]
    if ($a -gt $maxArea) { $maxArea=$a }
  }
  $ownArea=[double]$w*[double]$h
  $sizeLikeDialog = ($w -ge 300 -and $w -le 1600 -and $h -ge 150 -and $h -le 1200) -and (($maxArea -le 0) -or ($ownArea -lt ($maxArea*0.55)) -or (($script:WeChatSizes.Count -le 1) -and ($w -le 900)))
  $blind = ($text.Length -eq 0 -and $sizeLikeDialog)
  # 绿块足够大（宽 ≥40、高 ≥10）= 基本可以确定是「允许」按钮，此时 OCR 与否都能判定
  $hasGreen = ($null -ne $greenCenter) -and ($greenCenter.Count -ge 40) -and ($greenCenter.W -ge 40) -and ($greenCenter.H -ge 10) -and ($w -le 1200) -and ($h -le 900)
  if (-not $ocrExact -and -not $ocrNear -and -not $blind -and -not $hasGreen) {
    Write-Output ("DIAG OCR 文本=" + $text.Substring(0,[Math]::Min(60,$text.Length)) + " 允许=" + $allowLines.Count + " 拒绝=" + $denyLines.Count + " 宽=" + $w + " 高=" + $h + " 绿块=" + $(if($greenCenter){"$($greenCenter.Count)个 $($greenCenter.W)x$($greenCenter.H)"}else{'无'}))
    return $false
  }

  # ---- 生成点击候选点：OCR 词框并集 → 固定比例 → 左下区域栅格扫描 ----
  # 不同设备/缩放/微信版本下弹窗尺寸与按钮位置会变，不能只靠一个比例。
  $candidates = New-Object System.Collections.Generic.List[object]
  $addPoint = {
    param($px,$py)
    if ($px -lt $r.X + 5 -or $py -lt $r.Y + 5) { return }
    # 注意：$r 是把 Win32 RECT 塞进 Drawing.Rectangle，Width 字段实际是 Right、Height 字段实际是 Bottom
    if ($px -gt $r.Width - 5 -or $py -gt $r.Height - 5) { return }
    foreach ($c in $candidates) { if ([math]::Abs($c.X-$px) -le 6 -and [math]::Abs($c.Y-$py) -le 6) { return } }
    $candidates.Add([pscustomobject]@{ X=[int]$px; Y=[int]$py; Src='' })
  }
  # 1) 绿块中心（最可靠，实测别家设备 376x268 弹窗也能命中）
  if ($hasGreen) {
    $n=$candidates.Count
    & $addPoint ($r.X + $greenCenter.X) ($r.Y + $greenCenter.Y)
    if ($candidates.Count -gt $n) { $candidates[$n].Src='green' }
  }
  if ($allowLines.Count -ge 1) {
    try {
      $xs=@(); $ys=@(); $x2=@(); $y2=@()
      foreach ($wd in @($allowLines[0].Words)) {
        $br=$wd.BoundingRect
        $xs += [double]$br.X; $ys += [double]$br.Y
        $x2 += [double]($br.X + $br.Width); $y2 += [double]($br.Y + $br.Height)
      }
      if ($xs.Count -gt 0) {
        $minX=($xs | Measure-Object -Minimum).Minimum; $maxX=($x2 | Measure-Object -Maximum).Maximum
        $minY=($ys | Measure-Object -Minimum).Minimum; $maxY=($y2 | Measure-Object -Maximum).Maximum
        $n=$candidates.Count
        & $addPoint ($r.X + ($minX+$maxX)/2) ($r.Y + ($minY+$maxY)/2)
        if ($candidates.Count -gt $n) { $candidates[$n].Src='ocr' }
      }
    } catch {}
  }
  $n=$candidates.Count
  & $addPoint ($r.X + $w*0.285) ($r.Y + $h*0.81)
  if ($candidates.Count -gt $n) { $candidates[$n].Src='ratio' }
  foreach ($fx in 0.20,0.30,0.40) {
    foreach ($fy in 0.74,0.80,0.86) {
      $n=$candidates.Count
      & $addPoint ($r.X + $w*$fx) ($r.Y + $h*$fy)
      if ($candidates.Count -gt $n) { $candidates[$n].Src='grid' }
    }
  }

  # ---- 逐个候选点点击，点完确认弹窗是否真的关闭 ----
  $saved=$null
  try { $saved=[System.Windows.Forms.Cursor]::Position } catch {}
  $tried=@()
  foreach ($c in $candidates) {
    [void][Local2.Win]::SetCursorPos($c.X,$c.Y)
    Start-Sleep -Milliseconds 70
    [Local2.Win]::mouse_event(2,0,0,0,[IntPtr]::Zero)
    Start-Sleep -Milliseconds 60
    [Local2.Win]::mouse_event(4,0,0,0,[IntPtr]::Zero)
    Start-Sleep -Milliseconds 260
    $tried += ("{0}@{1},{2}" -f $c.Src,$c.X,$c.Y)
    if (-not [Local.Win]::IsWindow($hw)) {
      if ($saved) { [void][Local2.Win]::SetCursorPos($saved.X,$saved.Y) }
      if ($topMostSet) { [void][Local2.Win]::SetWindowPos($hw,[IntPtr](-2),0,0,0,0,0x0043) }
      $script:LastClickInfo = ('@' + $c.X + ',' + $c.Y + '（' + $c.Src + '）')
      return $true
    }
  }
  if ($saved) { [void][Local2.Win]::SetCursorPos($saved.X,$saved.Y) }
  if ($topMostSet) { [void][Local2.Win]::SetWindowPos($hw,[IntPtr](-2),0,0,0,0,0x0043) }

  # ---- 全部候选点都点不掉：存一张弹窗截图 + 诊断信息，方便远程定位 ----
  Write-Output ('DIAG 点击后弹窗未关闭 弹窗=' + $w + 'x' + $h + ' @' + $r.X + ',' + $r.Y + ' 已试=' + ($tried -join ' '))
  if (-not $script:DiagSaved) {
    $script:DiagSaved = $true
    try {
      $diagDir = Join-Path $PSScriptRoot 'logs\diag'
      New-Item -ItemType Directory -Force -Path $diagDir | Out-Null
      $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
      $bmp2 = New-Object Drawing.Bitmap $w,$h
      $g2=[Drawing.Graphics]::FromImage($bmp2)
      $g2.CopyFromScreen($r.X,$r.Y,0,0,$bmp2.Size)
      $g2.Dispose()
      $bmp2.Save((Join-Path $diagDir ("confirm-$stamp.png")),[Drawing.Imaging.ImageFormat]::Png)
      $bmp2.Dispose()
      $info = @(
        '时间: ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')
        '弹窗: ' + $w + 'x' + $h + ' @' + $r.X + ',' + $r.Y
        'OCR 文本: ' + $text
        '允许行数: ' + $allowLines.Count + '  拒绝行数: ' + $denyLines.Count
        '候选点: ' + ($tried -join ' ')
        '窗口类名: ' + $script:DiagClass
        '微信进程: ' + ($script:DiagProcName)
      )
      Set-Content -LiteralPath (Join-Path $diagDir ("confirm-$stamp.txt")) -Value $info -Encoding UTF8
      Write-Output ('DIAG 已保存诊断：logs\diag\confirm-' + $stamp + '.png / .txt')
    } catch {}
  }
  return $false
}
$handles=New-Object System.Collections.Generic.List[System.IntPtr]
$fg=[Local.Win]::GetForegroundWindow()
if ($fg -ne [IntPtr]::Zero) { $handles.Add($fg) }
foreach ($h in $script:WeChatHandles) {
  if ($h -ne [IntPtr]::Zero -and -not $handles.Contains($h)) { $handles.Add($h) }
}
foreach ($p in @(Get-Process Weixin,WeChat -ErrorAction SilentlyContinue)) {
  if ($p.MainWindowHandle -ne 0) {
    $h=[IntPtr]$p.MainWindowHandle
    if (-not $handles.Contains($h)) { $handles.Add($h) }
  }
}
# 注意：不能用 MainWindowHandle 排除窗口——微信 4.x 会把授权弹窗（562x401）
# 登记成进程的 MainWindowHandle，一排除就把真正要点的窗跳过了。
# 主窗口靠 Try-OcrAllow 里的尺寸范围（宽 200~900、高 120~700）挡掉即可。
foreach ($hw in $handles) {
  try { if (Try-OcrAllow $hw) { Write-Output ('已按微信授权弹窗的「允许」确认' + $(if($script:LastClickInfo){' ' + $script:LastClickInfo}else{''})); exit 0 } } catch { }
}
# 点不到时把看到的东西写进日志，便于下次直接判断是“没有弹窗”还是“弹窗结构不认识”
if ($script:Seen.Count -gt 0) {
  foreach ($s in $script:Seen) { Write-Output ('DIAG 未点击授权窗: ' + $s) }
} else {
  Write-Output 'DIAG 未点击授权窗: 未见任何微信授权确认窗'
}
# 把当时微信的所有顶层窗口打出来（类名/尺寸/坐标），换设备的故障靠这一行就能定位
try {
  $dump = @()
  foreach ($w2 in ([Windows.Automation.AutomationElement]::RootElement).FindAll([Windows.Automation.TreeScope]::Children,[Windows.Automation.Condition]::TrueCondition)) {
    try { $pr = Get-Process -Id $w2.Current.ProcessId -ErrorAction Stop } catch { continue }
    if ($pr.ProcessName -notmatch '^(Weixin|WeChat)') { continue }
    $rc = $w2.Current.BoundingRectangle
    $size = if ([double]::IsNaN($rc.Width) -or [double]::IsInfinity($rc.Width)) { 'iconic' } else { "$([int]$rc.Width)x$([int]$rc.Height)@$([int]$rc.X),$([int]$rc.Y)" }
    $dump += ("{0}:{1}" -f $w2.Current.ClassName, $size)
  }
  if ($dump.Count -gt 0) { Write-Output ('DIAG 当时微信窗口: ' + ($dump -join ' | ')) }
  else { Write-Output 'DIAG 当时微信窗口: 无（微信可能被关到托盘或没有窗口）' }
} catch {}
exit 2
