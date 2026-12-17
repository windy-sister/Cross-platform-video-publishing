# 只操作微信视频号窗口中有明确名称的控件。评论由用户在客户端发送。
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase
. (Join-Path $PSScriptRoot 'restore-wechat.ps1')
$desktop = [Windows.Automation.AutomationElement]::RootElement
$all = [Windows.Automation.Condition]::TrueCondition

function Get-ChannelWindow([string]$TitlePattern) {
    $windows = $desktop.FindAll([Windows.Automation.TreeScope]::Children, $all)
    foreach ($item in $windows) {
        try {
            if ($item.Current.Name -notmatch $TitlePattern) { continue }
            $owner = Get-Process -Id $item.Current.ProcessId -ErrorAction Stop
            if ($owner.ProcessName -match '^(Weixin|WeChat|WeChatAppEx|WeixinAppEx)$') { $item }
        } catch { continue }
    }
}

function Show-ChannelWindow($Window) {
    $pattern = $null
    if ($Window.TryGetCurrentPattern([Windows.Automation.WindowPattern]::Pattern, [ref]$pattern)) {
        if ($pattern.Current.WindowVisualState -eq [Windows.Automation.WindowVisualState]::Minimized) {
            $pattern.SetWindowVisualState([Windows.Automation.WindowVisualState]::Normal)
        }
    }
    try { $Window.SetFocus() } catch {
        if ($Window.Current.IsOffscreen) { throw '请恢复微信窗口并打开视频号。' }
    }
    Start-Sleep -Milliseconds 450
}

function Get-ClientKey($Window) {
    $process = Get-Process -Id $Window.Current.ProcessId
    return "$($process.Id)-$($process.StartTime.Ticks)-$($Window.Current.NativeWindowHandle)"
}

function Get-ClientList {
    foreach ($window in @(Get-ChannelWindow '^微信$')) {
        if ($window.Current.ClassName -match 'Login') { continue }
        $rect = $window.Current.BoundingRectangle
        if ($window.Current.ClassName -notmatch 'MainWindow' -and ($rect.Width -lt 600 -or $rect.Height -lt 400)) { continue }
        $key = Get-ClientKey $window
        $label = "微信窗口 · $($window.Current.ProcessId)"
        foreach ($field in 'main_window.avatar','main_window.navigation_bar.avatar','navigation_bar.avatar','self_nickname') {
            $condition = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::AutomationIdProperty, $field)
            $item = $window.FindFirst([Windows.Automation.TreeScope]::Descendants, $condition)
            if ($item -and $item.Current.Name -and $item.Current.Name -notmatch '^(头像|我|个人信息)$') {
                $label = "$($item.Current.Name) · $($window.Current.ProcessId)"
                break
            }
        }
        [pscustomobject]@{key=$key; label=$label}
    }
}

function Test-ClientOwner($Window, $Main) {
    $ownerId = $Window.Current.ProcessId
    for ($depth = 0; $depth -lt 5 -and $ownerId; $depth++) {
        if ($ownerId -eq $Main.Current.ProcessId) { return $true }
        $process = Get-CimInstance Win32_Process -Filter "ProcessId = $ownerId"
        if (-not $process -or $process.Name -notmatch '^(Weixin|WeChat|WeChatAppEx|WeixinAppEx)\.exe$') { break }
        $ownerId = $process.ParentProcessId
    }
    return $false
}

function Find-ChannelControl($Window, [string]$Pattern, [string]$Kinds) {
    $items = $Window.FindAll([Windows.Automation.TreeScope]::Descendants, $all)
    foreach ($item in $items) {
        $state = $item.Current
        if ($state.IsOffscreen -or -not $state.IsEnabled) { continue }
        if ($state.ControlType.ProgrammaticName -notmatch $Kinds) { continue }
        if (([string]$state.Name).Trim() -match $Pattern -or $state.HelpText -match $Pattern) { $item }
    }
}

function Get-VideoPlayer($Main) {
    # 微信 4.x 把视频号作为文档嵌在主窗口中，也可选择独立窗口显示。
    $windows = @(Get-ChannelWindow '^(微信)?视频号( - 微信)?$')
    if ($Main) {
        $windows = @($windows | Where-Object { Test-ClientOwner $_ $Main })
        $parents = @($Main)
    } else {
        $parents = @(Get-ChannelWindow '^微信$' | Where-Object { $_.Current.ClassName -notmatch 'Login' })
    }
    foreach ($window in $windows) { $window }
    foreach ($parent in $parents) {
        $condition = [Windows.Automation.PropertyCondition]::new(
            [Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Document)
        $documents = $parent.FindAll([Windows.Automation.TreeScope]::Descendants, $condition)
        foreach ($document in $documents) {
            if ($document.Current.Name -ne '视频号' -or $document.Current.IsOffscreen) { continue }
            $value = $null
            if ($document.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern, [ref]$value) -and
                $value.Current.Value -and $value.Current.Value -notmatch '^https://liteapp\.weixin\.qq\.com/a/finder/') { continue }
            $buttons = @(Find-ChannelControl $document '^(个人中心|下一个|独立窗口显示|上一个)$' '\.Button$')
            if ($buttons.Count) {
                $document
                break
            }
        }
    }
}

function Get-CurrentClip($Window) {
    # 视频号会预载相邻视频，只读取与当前文档可见区域重叠最大的播放卡片。
    $condition = [Windows.Automation.PropertyCondition]::new(
        [Windows.Automation.AutomationElement]::NameProperty, 'Video Player')
    $players = $Window.FindAll([Windows.Automation.TreeScope]::Descendants, $condition)
    $viewport = $Window.Current.BoundingRectangle
    $walker = [Windows.Automation.TreeWalker]::ControlViewWalker
    $candidates = foreach ($player in $players) {
        $card = $walker.GetParent($player)
        if (-not $card) { continue }
        $rect = [Windows.Rect]::Intersect($player.Current.BoundingRectangle, $viewport)
        if ($rect.IsEmpty -or $rect.Height -lt 30 -or $rect.Width -lt 30) { continue }
        [pscustomobject]@{ Card=$card; Area=($rect.Width * $rect.Height) }
    }
    $ordered = @($candidates | Sort-Object Area -Descending)
    if (-not $ordered.Count -or ($ordered.Count -gt 1 -and $ordered[1].Area -ge $ordered[0].Area * 0.9)) {
        throw '请保持单条视频在微信窗口中可见。'
    }
    $elements = $ordered[0].Card.FindAll([Windows.Automation.TreeScope]::Descendants, $all)
    $texts = @()
    $images = @()
    $playing = $null
    $duration = 0
    foreach ($element in $elements) {
        $state = $element.Current
        $name = ([string]$state.Name).Trim()
        if (-not $name) { continue }
        if ($state.ControlType -eq [Windows.Automation.ControlType]::Button) {
            if ($name -eq '暂停') { $playing = $true }
            if ($name -eq '播放') { $playing = $false }
            if ($name -match '^(喜欢|已喜欢|评论|分享)[，,]') { break }
        }
        if ($state.ControlType -eq [Windows.Automation.ControlType]::Image) { $images += $name }
        if ($state.ControlType -eq [Windows.Automation.ControlType]::Text) {
            if ($name -match '^\d+:\d{2}\s*/\s*(\d+):(\d{2})$') {
                $duration = [int]$Matches[1] * 60 + [int]$Matches[2]
            } elseif ($name -notmatch '^(\d+:\d{2}|独立窗口显示|倍速|音量|更多设置)$') {
                $texts += $name
            }
        }
    }
    $author = @($images | Where-Object { $texts -ccontains $_ } | Select-Object -First 1) -join ''
    # 弹幕以单字节点出现在正文前面，简介紧邻作者头像。
    $caption = @($texts | Where-Object { $_ -cne $author -and $_.Length -gt 1 } | Select-Object -Last 1) -join ''
    if (-not $caption) { throw '暂未读取到当前视频简介。' }
    $caption = $caption.Substring(0, [Math]::Min(600, $caption.Length))
    $commentOpen = @(Find-ChannelControl $Window '^(说点什么|发表评论|写评论|友善评论|留下你的精彩评论|说点什么吧)[.…。]*$' '\.Edit$').Count -eq 1
    return [pscustomobject]@{author=$author; caption=$caption; playing=$playing; duration=$duration; commentOpen=$commentOpen}
}

function Open-ChannelPlayer($Main) {
    $buttons = @(Find-ChannelControl $Main '^视频号$' '\.(Button|Hyperlink|MenuItem|ListItem|TabItem)$')
    if (-not $buttons.Count) {
        $discover = @(Find-ChannelControl $Main '^发现$' '\.(Button|Hyperlink|MenuItem|ListItem|TabItem)$')
        if ($discover.Count -eq 1) {
            Invoke-ChannelButton $Main '^发现$'
            Start-Sleep -Milliseconds 400
        } else {
            # 从托盘恢复时，内嵌网页的辅助控件可能比主窗口晚出现。
            for ($i = 0; $i -lt 8; $i++) {
                Start-Sleep -Milliseconds 300
                if (@(Get-VideoPlayer $Main).Count) { return }
                if (@(Find-ChannelControl $Main '^视频号$' '\.(Button|Hyperlink|MenuItem|ListItem|TabItem)$').Count) { break }
            }
        }
    }
    Invoke-ChannelButton $Main '^视频号$'
}

function Invoke-ChannelButton($Window, [string]$Pattern) {
    $buttons = @(Find-ChannelControl $Window $Pattern '\.(Button|Hyperlink|MenuItem|ListItem|TabItem)$')
    if ($buttons.Count -ne 1) {
        if ($Window.Current.Name -eq '微信') { throw '请在微信左侧点击「发现」→「视频号」，保持页面打开，然后点「连接并开始浏览」。' }
        throw '无法唯一识别该按钮，请在微信视频号窗口手动操作。'
    }
    $invoke = $null
    if (-not $buttons[0].TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref]$invoke)) {
        if ($buttons[0].TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern, [ref]$invoke)) {
            $invoke.Select()
            return
        }
        throw '当前微信版本未开放此按钮的辅助操作，请在视频号窗口点击。'
    }
    $invoke.Invoke()
}

function Step-ChannelVideo($Window, [bool]$Next) {
    $direction = if ($Next) { '下一条' } else { '上一条' }
    $pattern = if ($Next) { '^(下一条|下一个视频|下一条视频|下一个)$' } else { '^(上一条|上一个视频|上一条视频|上一个)$' }
    $isButton = [Windows.Automation.PropertyCondition]::new(
        [Windows.Automation.AutomationElement]::ControlTypeProperty, [Windows.Automation.ControlType]::Button)
    for ($i = 0; $i -lt 10; $i++) {
        # 播放器的翻页按钮在鼠标离开后可被标为 Offscreen，仍保留可调用的 InvokePattern。
        $buttons = @($Window.FindAll([Windows.Automation.TreeScope]::Descendants, $isButton) |
            Where-Object { $_.Current.Name.Trim() -match $pattern -and $_.Current.IsEnabled })
        if ($buttons.Count -eq 1) {
            $invoke = $null
            if ($buttons[0].TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref]$invoke)) {
                $invoke.Invoke()
                Write-Output "已点击$direction。"
                return
            }
        }
        Start-Sleep -Milliseconds 300
    }
    throw "未找到可用的「$direction」按钮。请在微信中回到视频号播放页，保持窗口可见后重试。"
}

function Test-ChannelIdentity($Window, [string]$Account) {
    $name = [regex]::Escape($Account)
    $pattern = "^(?:当前身份|当前账号|登录账号|当前视频号|评论身份)[：:，, ]+\s*$name$"
    $labels = @(Find-ChannelControl $Window $pattern '\.(Button|Text|MenuItem|Hyperlink)$')
    foreach ($label in $labels) {
        if ($label.Current.Name.Trim() -cmatch $pattern -or $label.Current.HelpText -cmatch $pattern) { return $true }
    }
    $identityControls = @(Find-ChannelControl $Window "^$name$" '\.(Button|Hyperlink|Text)$')
    foreach ($item in $identityControls) {
        if ($item.Current.Name.Trim() -ceq $Account -and
            $item.Current.AutomationId -match '(^|[._-])(current_account|current_identity|my_nickname|self_nickname)$') {
            return $true
        }
    }
    return $false
}

function Select-ChannelIdentity($Window, [string]$Account) {
    if (-not $Account) {
        Write-Output '使用电脑版微信当前身份。'
        return
    }
    if (Test-ChannelIdentity $Window $Account) {
        Write-Output "已核对当前身份「$Account」。"
        return
    }
    $switch = '^(切换身份|切换视频号|切换评论身份)$'
    $buttons = @(Find-ChannelControl $Window $switch '\.(Button|Hyperlink|MenuItem|ListItem|TabItem)$')
    if ($buttons.Count -eq 1) {
        Invoke-ChannelButton $Window $switch
        Start-Sleep -Milliseconds 400
        $choices = @(Find-ChannelControl $Window ('^' + [regex]::Escape($Account) + '$') '\.(RadioButton|MenuItem|ListItem)$' |
            Where-Object { $_.Current.Name.Trim() -ceq $Account })
        if ($choices.Count -eq 1) {
            $selection = $null
            if ($choices[0].TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern, [ref]$selection)) {
                $selection.Select()
            } elseif ($choices[0].TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref]$selection)) {
                $selection.Invoke()
            }
            for ($attempt = 0; $attempt -lt 5; $attempt++) {
                Start-Sleep -Milliseconds 400
                if (Test-ChannelIdentity $Window $Account) {
                    Write-Output "已切换并核对「$Account」。"
                    return
                }
            }
        }
    }
    throw "微信未能确认「$Account」。请在客户端切换到该身份后重试，或核对身份后选择「当前微信身份」。"
}

function Set-ChannelText($Window, [string]$Pattern, [string]$Value) {
    $edits = @(Find-ChannelControl $Window $Pattern '\.Edit$')
    if ($edits.Count -ne 1 -or $edits[0].Current.IsPassword) { throw '未找到唯一的输入框，请打开对应页面，或从工作台复制文字。' }
    $edit = $null
    if (-not $edits[0].TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern, [ref]$edit)) {
        throw '客户端未开放文字填写，请从工作台复制后粘贴。'
    }
    if ($edit.Current.Value -and $edit.Current.Value -ne $Value) { throw '输入框已有文字，请先处理已有内容。' }
    $edit.SetValue($Value)
    if ($edit.Current.Value -ne $Value) { throw '未能核对输入结果，请检查微信窗口。' }
}

try {
    $job = [Console]::In.ReadToEnd() | ConvertFrom-Json
    if ($job.action -eq 'clients') {
        ConvertTo-Json -InputObject @(Get-ClientList) -Compress
        exit 0
    }
    $selectedMain = $null
    if ($job.clientKey) {
        if ($job.clientKey -notmatch '^(\d+)-(\d+)-(-?\d+)$') { throw '微信窗口标识无效。' }
        $selectedProcess = Get-Process -Id ([int]$Matches[1]) -ErrorAction SilentlyContinue
        if (-not $selectedProcess -or $selectedProcess.StartTime.Ticks -ne [long]$Matches[2]) {
            throw '微信已退出或重启，请重新读取微信窗口。'
        }
        if ($job.action -ne 'inspect') { Restore-WeChatMainWindow -Handle ([long]$Matches[3]) }
        $main = @(Get-ChannelWindow '^微信$' | Where-Object { (Get-ClientKey $_) -eq $job.clientKey })
        if ($main.Count -ne 1) { throw '所选微信窗口已关闭或重新登录，请重新读取微信窗口。' }
        $selectedMain = $main[0]
        if ($job.action -ne 'inspect') { Show-ChannelWindow $selectedMain }
    } elseif ($job.action -in @('open','search')) {
        Restore-WeChatMainWindow
    }
    $channels = @(Get-VideoPlayer $selectedMain)
    if ($channels.Count -eq 0 -and $job.action -in @('open','search')) {
        if (-not $job.clientKey) {
            $main = @(Get-ChannelWindow '^微信$' | Where-Object { $_.Current.ClassName -notmatch 'Login' })
        }
        if ($main.Count -ne 1) { throw '请登录电脑版微信并打开视频号。' }
        Show-ChannelWindow $main[0]
        if (-not @(Get-VideoPlayer $selectedMain).Count) { Open-ChannelPlayer $main[0] }
        for ($i = 0; $i -lt 20; $i++) {
            Start-Sleep -Milliseconds 300
            $channels = @(Get-VideoPlayer $selectedMain)
            if ($channels.Count) { break }
        }
    }
    if ($channels.Count -ne 1) { throw '请在电脑版微信中打开一个视频号窗口，然后重试。' }
    $window = $channels[0]
    if ($job.action -eq 'inspect') {
        if ($job.account -and -not (Test-ChannelIdentity $window $job.account)) { throw '当前视频号身份待核对。' }
        Get-CurrentClip $window | ConvertTo-Json -Compress
        exit 0
    }
    if ($window.Current.ControlType -ne [Windows.Automation.ControlType]::Document) {
        Show-ChannelWindow $window
    }
    Select-ChannelIdentity $window $job.account
    switch ($job.action) {
        'open' { Write-Output '视频号窗口已就绪。' }
        'next' { Step-ChannelVideo $window $true }
        'previous' { Step-ChannelVideo $window $false }
        'search' {
            $search = '^(搜索|搜一搜|搜索视频号|搜索视频、账号)$'
            if (-not @(Find-ChannelControl $window $search '\.Edit$').Count) {
                Invoke-ChannelButton $window $search
                Start-Sleep -Milliseconds 500
            }
            Set-ChannelText $window $search $job.author
            Write-Output '已填写作者名称，请在微信中选择正确的作者和视频。'
        }
        'fill' {
            $exact = '^' + [regex]::Escape($job.author) + '$'
            $names = @(Find-ChannelControl $window $exact '\.(Text|Hyperlink|Button)$')
            if ($names.Count -ne 1) { throw '无法核对指定作者，请打开目标视频的评论区。' }
            Set-ChannelText $window '^(说点什么|发表评论|写评论|友善评论|留下你的精彩评论|说点什么吧)[.…。]*$' $job.text
            Write-Output '已填写评论，请核对视频、作者和当前身份，在微信里点击发送。'
        }
        default { throw '未知客户端操作。' }
    }
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
