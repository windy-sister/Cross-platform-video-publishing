# 媒体工作台 · 发布控制台（WinForms 图形界面）
# 用法：双击 启动控制台.exe（无终端），或 powershell -STA -File gui.ps1
param(
  [switch]$SelfTest,
  [switch]$TestCollect,
  [string]$TestScan = '',
  [string]$StartPath = '',
  [string]$StartMode = '',
  [string]$Workspace = ''
)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$script:StartupEnvLines = $null
if (-not $SelfTest) {
  # 启动时只跑一次环境检查，结果复用到日志区/状态栏（以前启动会连跑两次）
  try { $script:StartupEnvLines = @(& (Join-Path $PSScriptRoot 'check-environment.ps1') -Quiet -PassThru) }
  catch {
    [System.Windows.Forms.MessageBox]::Show("环境检查未通过：`n$($_.Exception.Message)`n`n请双击 环境检查.cmd 查看详情。", '媒体工作台') | Out-Null
    exit 1
  }
}
$script:Engine = Join-Path $PSScriptRoot 'auto-publish.ps1'
$script:WinPS = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
if (-not (Test-Path -LiteralPath $script:WinPS)) { $script:WinPS = Join-Path $PSHOME 'powershell.exe' }
. (Join-Path $PSScriptRoot 'portable-settings.ps1')
if (-not $Workspace) { $Workspace = Resolve-PortablePath $PortableSettings.Workspace }
$script:DataWorkspace = $Workspace
$script:Plan = @()
$script:Proc = $null
$script:LogFile = ''
$script:ErrFile = ''
$script:ReadOffset = 0
$script:Timer = $null
$script:ItemsByName = @{}
$script:CurrentAccount = ''

function New-Color([int]$r, [int]$g, [int]$b) { return [System.Drawing.Color]::FromArgb($r, $g, $b) }
$C_BG = New-Color 7 10 17
$C_PANEL = New-Color 15 23 38
$C_PANEL2 = New-Color 10 16 27
$C_TEXT = New-Color 232 239 249
$C_MUTED = New-Color 132 147 171
$C_ACCENT = New-Color 56 189 248
$C_ACCENT2 = New-Color 99 102 241
$C_POS = New-Color 52 211 153
$C_NEG = New-Color 248 113 113
$F_UI = New-Object System.Drawing.Font('Microsoft YaHei UI', 9)
$F_UI_SM = New-Object System.Drawing.Font('Microsoft YaHei UI', 8.5)
$F_TITLE = New-Object System.Drawing.Font('Microsoft YaHei UI', 20, [System.Drawing.FontStyle]::Bold)
$F_SUB = New-Object System.Drawing.Font('Microsoft YaHei UI', 9)
$F_MONO = New-Object System.Drawing.Font('Consolas', 9)
Add-Type -TypeDefinition @"
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;
namespace MediaUi {
  public class RoundedPanel : Panel {
    public int Radius { get; set; }
    public Color BorderColor { get; set; }
    public RoundedPanel() { Radius = 14; BorderColor = Color.FromArgb(34,47,66); SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer|ControlStyles.ResizeRedraw, true); }
    protected override void OnPaintBackground(PaintEventArgs e) { }
    protected override void OnPaint(PaintEventArgs e) {
      e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
      int r = Math.Max(2, Math.Min(Radius, Math.Min(Width, Height) / 2));
      var rect = new Rectangle(0, 0, Width - 1, Height - 1);
      using (var path = new GraphicsPath()) {
        path.AddArc(rect.X, rect.Y, r*2, r*2, 180, 90);
        path.AddArc(rect.Right-r*2, rect.Y, r*2, r*2, 270, 90);
        path.AddArc(rect.Right-r*2, rect.Bottom-r*2, r*2, r*2, 0, 90);
        path.AddArc(rect.X, rect.Bottom-r*2, r*2, r*2, 90, 90);
        path.CloseFigure();
        using (var b = new SolidBrush(BackColor)) e.Graphics.FillPath(b, path);
        using (var pn = new Pen(BorderColor, 1)) e.Graphics.DrawPath(pn, path);
      }
    }
  }
}
"@ -ReferencedAssemblies System.Drawing,System.Windows.Forms -ErrorAction Stop


# 按屏幕可用区域自适应：笔记本 1280x800 / 1366x768 也能完整显示
$workArea = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$winW = [Math]::Min(1320, [Math]::Max(980, $workArea.Width - 40))
$winH = [Math]::Min(860, [Math]::Max(620, $workArea.Height - 40))
$logRowH = if ($winH -lt 760) { 190 } else { 250 }
$form = New-Object System.Windows.Forms.Form
$form.Text = '媒体工作台 · 发布控制台'
$form.ClientSize = New-Object System.Drawing.Size($winW, $winH)
$form.MinimumSize = New-Object System.Drawing.Size([Math]::Min(1000, $winW), [Math]::Min(640, $winH))
$form.StartPosition = 'CenterScreen'
$form.BackColor = $C_BG
$form.ForeColor = $C_TEXT
$form.Font = $F_UI

$root = New-Object System.Windows.Forms.TableLayoutPanel
$root.Dock = 'Fill'
$root.ColumnCount = 1
$root.RowCount = 7
$root.BackColor = $C_BG
$root.Padding = New-Object System.Windows.Forms.Padding(18, 10, 14, 10)

function Add-Row($panel, [int]$index, [string]$sizeType, [int]$height) {
  $style = New-Object System.Windows.Forms.RowStyle
  $style.SizeType = $sizeType
  if ($sizeType -eq 'Percent') { $style.Height = 100 } elseif ($height -ge 0) { $style.Height = $height }
  $panel.RowStyles.Add($style) | Out-Null
}
Add-Row $root 0 'Absolute' 88
Add-Row $root 1 'Absolute' 58
Add-Row $root 2 'Absolute' 82  # 选项多了一行，允许换行显示
Add-Row $root 3 'Percent' -1
Add-Row $root 4 'Absolute' 56
Add-Row $root 5 'Absolute' $logRowH
Add-Row $root 6 'Absolute' 28

# ---------- 1. 标题 ----------
$header = New-Object System.Windows.Forms.Panel
$header.Dock = 'Fill'
$header.BackColor = $C_BG
$title = New-Object System.Windows.Forms.Label
$title.Text = '媒体工作台'
$title.Font = $F_TITLE
$title.ForeColor = $C_TEXT
$title.AutoSize = $true
$title.Location = New-Object System.Drawing.Point(60, 8)
$sub = New-Object System.Windows.Forms.Label
$sub.Text = '视频号 · 自动发布 + 视频数据采集控制台'
$sub.Font = $F_SUB
$sub.ForeColor = $C_MUTED
$sub.AutoSize = $true
$sub.Location = New-Object System.Drawing.Point(62, 48)
$logoPanel = New-Object System.Windows.Forms.Panel
$logoPanel.Size = New-Object System.Drawing.Size(46,46)
$logoPanel.Location = New-Object System.Drawing.Point(0,8)
$logoPanel.BackColor = $C_ACCENT
$logoLabel = New-Object System.Windows.Forms.Label
$logoLabel.Text = '媒'
$logoLabel.Dock = "Fill"
$logoLabel.TextAlign = "MiddleCenter"
$logoLabel.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 16, [System.Drawing.FontStyle]::Bold)
$logoLabel.ForeColor = [System.Drawing.Color]::White
$logoPanel.Controls.Add($logoLabel)
$header.Controls.Add($logoPanel)
$header.Controls.Add($title)
$header.Controls.Add($sub)
$root.Controls.Add($header, 0, 0)

# ---------- 2. 目录选择 ----------
$pathPanel = New-Object System.Windows.Forms.TableLayoutPanel
$pathPanel.Dock = 'Fill'
$pathPanel.ColumnCount = 4
$pathPanel.RowCount = 1
$pathPanel.Padding = New-Object System.Windows.Forms.Padding(10, 0, 10, 0)
$pathPanel.BackColor = $C_PANEL
$cs0 = New-Object System.Windows.Forms.ColumnStyle
$cs0.SizeType = 'Absolute'
$cs0.Width = 82
$null = $pathPanel.ColumnStyles.Add($cs0)
$cs1 = New-Object System.Windows.Forms.ColumnStyle
$cs1.SizeType = 'Percent'
$cs1.Width = 100
$null = $pathPanel.ColumnStyles.Add($cs1)
$cs2 = New-Object System.Windows.Forms.ColumnStyle
$cs2.SizeType = 'Absolute'
$cs2.Width = 110
$null = $pathPanel.ColumnStyles.Add($cs2)
$cs3 = New-Object System.Windows.Forms.ColumnStyle
$cs3.SizeType = 'Absolute'
$cs3.Width = 110
$null = $pathPanel.ColumnStyles.Add($cs3)

$lblPath = New-Object System.Windows.Forms.Label
$lblPath.Text = '素材目录'
$lblPath.ForeColor = $C_MUTED
$lblPath.TextAlign = 'MiddleLeft'
$lblPath.Dock = 'Fill'

$pathBox = New-Object System.Windows.Forms.TextBox
$pathBox.Dock = 'Fill'
$pathBox.BackColor = $C_PANEL2
$pathBox.ForeColor = $C_TEXT
$pathBox.BorderStyle = 'FixedSingle'
$pathBox.Font = $F_UI
$pathBox.Margin = New-Object System.Windows.Forms.Padding(0, 9, 8, 9)

function New-FlatButton([string]$text, [System.Drawing.Color]$back, [System.Drawing.Color]$fore) {
  $b = New-Object System.Windows.Forms.Button
  $b.Text = $text
  $b.FlatStyle = 'Flat'
  $b.FlatAppearance.BorderSize = 0
  $b.BackColor = $back
  $b.ForeColor = $fore
  $b.Font = $F_UI
  $b.Cursor = 'Hand'
  $b.Dock = 'Fill'
  $b.Margin = New-Object System.Windows.Forms.Padding(4)
  return $b
}
$btnBrowse = New-FlatButton '选择文件夹' $C_PANEL $C_TEXT
$btnScan = New-FlatButton '识别账号' $C_ACCENT ([System.Drawing.Color]::White)
$pathPanel.Controls.Add($lblPath, 0, 0)
$pathPanel.Controls.Add($pathBox, 1, 0)
$pathPanel.Controls.Add($btnBrowse, 2, 0)
$pathPanel.Controls.Add($btnScan, 3, 0)
$pathCard = New-Object MediaUi.RoundedPanel
$pathCard.Dock = 'Fill'
$pathCard.BackColor = $C_PANEL
$pathCard.Radius = 12
$pathCard.BorderColor = (New-Color 34 47 66)
$pathCard.Padding = New-Object System.Windows.Forms.Padding(7, 0, 7, 0)
$pathPanel.Dock = 'Fill'
$pathPanel.BackColor = $C_PANEL
$pathCard.Controls.Add($pathPanel)
$root.Controls.Add($pathCard, 0, 1)

# ---------- 3. 选项 ----------
$optPanel = New-Object System.Windows.Forms.FlowLayoutPanel
$optPanel.Dock = 'Fill'
$optPanel.BackColor = $C_BG
$optPanel.FlowDirection = 'LeftToRight'
$optPanel.WrapContents = $false
$optPanel.Padding = New-Object System.Windows.Forms.Padding(0, 8, 0, 4)

function New-Option([string]$text) {
  $l = New-Object System.Windows.Forms.Label
  $l.Text = $text
  $l.ForeColor = $C_TEXT
  $l.AutoSize = $true
  $l.Margin = New-Object System.Windows.Forms.Padding(0, 7, 4, 0)
  return $l
}
$rbPublish = New-Object System.Windows.Forms.RadioButton
$rbPublish.Text = '发布 + 采集数据'
$rbPublish.ForeColor = $C_TEXT
$rbPublish.AutoSize = $true
$rbPublish.Checked = $true
$rbPublish.Margin = New-Object System.Windows.Forms.Padding(0, 6, 14, 0)
$rbCollect = New-Object System.Windows.Forms.RadioButton
$rbCollect.Text = '只采集数据'
$rbCollect.ForeColor = $C_TEXT
$rbCollect.AutoSize = $true
$rbCollect.Margin = New-Object System.Windows.Forms.Padding(0, 6, 18, 0)

function New-Check([string]$text) {
  $c = New-Object System.Windows.Forms.CheckBox
  $c.Text = $text
  $c.ForeColor = $C_TEXT
  $c.AutoSize = $true
  $c.Margin = New-Object System.Windows.Forms.Padding(0, 6, 16, 0)
  return $c
}
$chkSkip = New-Check '跳过采集'
$chkDry = New-Check '预览模式（不发布）'
$chkDry.Checked = $true
$chkOpen = New-Check '完成后打开看板'
$chkOpen.Checked = $true
$chkDSH = New-Check '启动 DSH'
$chkDSH.Visible = $false
$chkClose = New-Check '完成后关浏览器'
$chkClose.Checked = $true
$chkDraft = New-Check '仅存草稿'
$chkSched = New-Check '微信定时发表（同账号每隔1小时）'
$chkSwitch = New-Check '账号不符时退出重登'
$chkSwitch.Checked = $false
$chkSched.Checked = $true
$chkDraft.Add_CheckedChanged({
  if ($chkDraft.Checked) {
    $chkSched.Checked = $false
    $chkSched.Enabled = $false
  } else {
    $chkSched.Enabled = $true
    if (-not $chkSched.Checked) { $chkSched.Checked = $true }
  }
})
$chkSched.Add_CheckedChanged({
  if ($chkSched.Checked -and $chkDraft.Checked) { $chkDraft.Checked = $false }
})
$chkAdmins = New-Check '含管理员'
$chkAdmins.Visible = $false
$chkAdmins.Add_CheckedChanged({ if ($rbCollect.Checked) { Load-KnownAccounts } })
$optPanel.Controls.AddRange(@($rbPublish, $rbCollect, $chkDraft, $chkSched, $chkAdmins, $chkSkip, $chkDry, $chkSwitch, $chkOpen, $chkDSH, $chkClose))
$optPanel.WrapContents = $true
$tip = New-Object System.Windows.Forms.ToolTip
$tip.SetToolTip($chkSwitch, '账号正确时保持登录。账号不符时退出当前视频号助手并重新登录，按登记角色和昵称选择目标账号。')
$root.Controls.Add($optPanel, 0, 2)

# ---------- 4. 账号列表 ----------
$listPanel = New-Object System.Windows.Forms.Panel
$listPanel.Dock = 'Fill'
$listPanel.BackColor = $C_PANEL
$listPanel.Padding = New-Object System.Windows.Forms.Padding(1)
$listTitle = New-Object System.Windows.Forms.Label
$listTitle.Text = '视频号账号　·　勾选要处理的账号'
$listTitle.Dock = 'Top'
$listTitle.Height = 32
$listTitle.ForeColor = $C_MUTED
$listTitle.BackColor = $C_PANEL
$listTitle.Padding = New-Object System.Windows.Forms.Padding(10, 9, 0, 0)
$grid = New-Object System.Windows.Forms.DataGridView
$grid.Dock = 'Fill'
$grid.BackgroundColor = $C_PANEL2
$grid.BorderStyle = 'None'
$grid.CellBorderStyle = 'None'
$grid.ColumnHeadersBorderStyle = 'Single'
$grid.RowHeadersBorderStyle = 'None'
$grid.GridColor = (New-Color 32 42 70)
$grid.RowHeadersVisible = $false
$grid.AllowUserToAddRows = $false
$grid.AllowUserToDeleteRows = $false
$grid.AllowUserToResizeRows = $false
$grid.SelectionMode = 'FullRowSelect'
$grid.MultiSelect = $false
$grid.EditMode = 'EditOnEnter'
$grid.Add_CurrentCellDirtyStateChanged({
  if ($grid.IsCurrentCellDirty) { $grid.CommitEdit([System.Windows.Forms.DataGridViewDataErrorContexts]::Commit) }
})
$grid.EnableHeadersVisualStyles = $false
$grid.ColumnHeadersHeight = 34
$grid.RowTemplate.Height = 34
$grid.ColumnHeadersDefaultCellStyle.BackColor = (New-Color 17 24 46)
$grid.ColumnHeadersDefaultCellStyle.ForeColor = $C_MUTED
$grid.ColumnHeadersDefaultCellStyle.Font = $F_UI_SM
$grid.ColumnHeadersDefaultCellStyle.SelectionBackColor = (New-Color 17 24 46)
$grid.DefaultCellStyle.BackColor = $C_PANEL2
$grid.DefaultCellStyle.ForeColor = $C_TEXT
$grid.DefaultCellStyle.SelectionBackColor = (New-Color 22 47 70)
$grid.DefaultCellStyle.SelectionForeColor = $C_TEXT
$grid.DefaultCellStyle.Font = $F_UI
$grid.DefaultCellStyle.Padding = New-Object System.Windows.Forms.Padding(6, 0, 0, 0)
$colCheck = New-Object System.Windows.Forms.DataGridViewCheckBoxColumn
$colCheck.HeaderText = ''
$colCheck.Width = 44
$colCheck.Name = 'check'
$colName = New-Object System.Windows.Forms.DataGridViewTextBoxColumn
$colName.HeaderText = '账号'
$colName.Width = 210
$colName.ReadOnly = $true
$colCount = New-Object System.Windows.Forms.DataGridViewTextBoxColumn
$colCount.HeaderText = '视频数'
$colCount.Width = 70
$colCount.ReadOnly = $true
$colStatus = New-Object System.Windows.Forms.DataGridViewTextBoxColumn
$colStatus.HeaderText = '状态'
$colStatus.Width = 120
$colStatus.ReadOnly = $true
$colDir = New-Object System.Windows.Forms.DataGridViewTextBoxColumn
$colDir.HeaderText = '素材目录'
$colDir.AutoSizeMode = 'Fill'
$colDir.ReadOnly = $true
$null = $grid.Columns.Add($colCheck)
$null = $grid.Columns.Add($colName)
$null = $grid.Columns.Add($colCount)
$null = $grid.Columns.Add($colStatus)
$null = $grid.Columns.Add($colDir)
$listPanel.Controls.Add($grid)
$listPanel.Controls.Add($listTitle)
$root.Controls.Add($listPanel, 0, 3)

# ---------- 5. 操作按钮 ----------
$btnPanel = New-Object System.Windows.Forms.FlowLayoutPanel
$btnPanel.Dock = 'Fill'
$btnPanel.FlowDirection = 'LeftToRight'
$btnPanel.BackColor = $C_BG
$btnPanel.Padding = New-Object System.Windows.Forms.Padding(0, 8, 0, 4)
$btnStart = New-FlatButton '预览计划' $C_ACCENT ([System.Drawing.Color]::White)
$btnStart.Dock = 'None'
$btnStart.Width = 150
$btnStart.Height = 36
$chkDry.Add_CheckedChanged({ if ($chkDry.Checked) { $btnStart.Text = '预览计划' } else { $btnStart.Text = '开始执行' } })
$btnStop = New-FlatButton '停止' $C_PANEL $C_NEG
$btnStop.Dock = 'None'
$btnStop.Width = 90
$btnStop.Height = 36
$btnStop.Enabled = $false
$btnBoard = New-FlatButton '打开看板' $C_PANEL $C_TEXT
$btnBoard.Dock = 'None'
$btnBoard.Width = 105
$btnBoard.Height = 36
$btnLogs = New-FlatButton '日志目录' $C_PANEL $C_TEXT
$btnLogs.Dock = 'None'
$btnLogs.Width = 100
$btnLogs.Height = 36
$btnSync = New-FlatButton '刷新微信账号' $C_PANEL $C_ACCENT2
$btnSync.Dock = 'None'
$btnSync.Width = 130
$btnSync.Height = 36
$btnEnvCheck = New-FlatButton '复查环境' $C_PANEL $C_TEXT
$btnEnvCheck.Dock = 'None'
$btnEnvCheck.Width = 100
$btnEnvCheck.Height = 36
$btnPending = New-FlatButton '待核对记录' $C_PANEL $C_TEXT
$btnPending.Dock = 'None'
$btnPending.Width = 110
$btnPending.Height = 36
$btnPanel.Controls.AddRange(@($btnStart, $btnStop, $btnBoard, $btnLogs, $btnEnvCheck, $btnPending, $btnSync))
$btnStart.Visible = $true
$root.Controls.Add($btnPanel, 0, 4)

# ---------- 6. 日志 ----------
$logBox = New-Object System.Windows.Forms.RichTextBox
$logBox.Dock = 'Fill'
$logBox.BackColor = New-Color 5 8 16
$logBox.ForeColor = New-Color 190 202 235
$logBox.Font = $F_MONO
$logBox.BorderStyle = 'FixedSingle'
$logBox.ReadOnly = $true
$logBox.WordWrap = $false
$logBox.DetectUrls = $false
$logCard = New-Object MediaUi.RoundedPanel
$logCard.Dock = 'Fill'
$logCard.BackColor = $C_PANEL2
$logCard.Radius = 14
$logCard.BorderColor = (New-Color 30 43 62)
$logHead = New-Object System.Windows.Forms.Label
$logHead.Text = '运行日志　·　实时输出'
$logHead.Dock = 'Top'
$logHead.Height = 28
$logHead.Padding = New-Object System.Windows.Forms.Padding(12, 7, 0, 0)
$logHead.Font = $F_UI_SM
$logHead.ForeColor = $C_MUTED
$logHead.BackColor = $C_PANEL2
$logBox.Dock = 'Fill'
$logBox.BorderStyle = 'None'
$logCard.Controls.Add($logBox)
$logCard.Controls.Add($logHead)
$root.Controls.Add($logCard, 0, 5)

# ---------- 7. 状态 ----------
$statusPanel = New-Object System.Windows.Forms.Panel
$statusPanel.Dock = 'Fill'
$statusPanel.BackColor = $C_BG
$statusLabel = New-Object System.Windows.Forms.Label
$statusLabel.Text = '就绪：请选择素材目录，点击“识别账号”'
$statusLabel.Dock = 'Fill'
$statusLabel.ForeColor = $C_MUTED
$statusLabel.TextAlign = 'MiddleLeft'

$envBadge = New-Object System.Windows.Forms.Label
$envBadge.Text = '微信：未检查'
$envBadge.Dock = 'Fill'
$envBadge.ForeColor = $C_MUTED
$envBadge.TextAlign = 'MiddleRight'
$envBadge.Font = $F_UI_SM

$statusTable = New-Object System.Windows.Forms.TableLayoutPanel
$statusTable.Dock = 'Fill'
$statusTable.ColumnCount = 2
$statusTable.RowCount = 1
$statusTable.ColumnStyles.Add((New-Object System.Windows.Forms.ColumnStyle([System.Windows.Forms.SizeType]::Percent, 100))) | Out-Null
$statusTable.ColumnStyles.Add((New-Object System.Windows.Forms.ColumnStyle([System.Windows.Forms.SizeType]::Absolute, 230))) | Out-Null
$statusTable.Controls.Add($statusLabel, 0, 0)
$statusTable.Controls.Add($envBadge, 1, 0)
$statusPanel.Controls.Add($statusTable)
$root.Controls.Add($statusPanel, 0, 6)

# ---------- 8. 右侧任务概览（视觉方案 A） ----------
$side = New-Object System.Windows.Forms.Panel
$side.Dock = 'Fill'
$side.BackColor = $C_PANEL2
$side.Padding = New-Object System.Windows.Forms.Padding(18, 16, 18, 14)
$side.AutoScroll = $true

$sideCap = New-Object System.Windows.Forms.Label
$sideCap.Text = 'CURRENT TASK'
$sideCap.Font = $F_UI_SM
$sideCap.ForeColor = $C_MUTED
$sideCap.AutoSize = $true
$sideCap.Location = New-Object System.Drawing.Point(18, 18)
$side.Controls.Add($sideCap)

$sideTask = New-Object System.Windows.Forms.Label
$sideTask.Text = '发布控制台'
$sideTask.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 16, [System.Drawing.FontStyle]::Bold)
$sideTask.ForeColor = $C_TEXT
$sideTask.AutoSize = $true
$sideTask.Location = New-Object System.Drawing.Point(18, 40)
$side.Controls.Add($sideTask)

$sideStatus = New-Object System.Windows.Forms.Label
$sideStatus.Text = '系统就绪 · 本地工作区'
$sideStatus.Font = $F_UI_SM
$sideStatus.ForeColor = $C_POS
$sideStatus.AutoSize = $false
$sideStatus.Size = New-Object System.Drawing.Size(264, 22)
$sideStatus.AutoEllipsis = $true
$sideStatus.Location = New-Object System.Drawing.Point(18, 76)
$side.Controls.Add($sideStatus)

$sideDiv = New-Object System.Windows.Forms.Panel
$sideDiv.Location = New-Object System.Drawing.Point(18, 104)
$sideDiv.Size = New-Object System.Drawing.Size(264, 1)
$sideDiv.BackColor = (New-Color 36 47 66)
$side.Controls.Add($sideDiv)

$sideStats = New-Object System.Windows.Forms.TableLayoutPanel
$sideStats.Location = New-Object System.Drawing.Point(18, 116)
$sideStats.Size = New-Object System.Drawing.Size(264, 112)
$sideStats.ColumnCount = 2
$sideStats.RowCount = 2
$sideStats.ColumnStyles.Add((New-Object System.Windows.Forms.ColumnStyle([System.Windows.Forms.SizeType]::Percent, 50))) | Out-Null
$sideStats.ColumnStyles.Add((New-Object System.Windows.Forms.ColumnStyle([System.Windows.Forms.SizeType]::Percent, 50))) | Out-Null
$sideStats.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::Percent, 50))) | Out-Null
$sideStats.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::Percent, 50))) | Out-Null

function New-SideStat([string]$caption) {
  $p = New-Object System.Windows.Forms.Panel
  $p.Dock = 'Fill'
  $p.BackColor = $C_PANEL
  $p.Margin = New-Object System.Windows.Forms.Padding(0, 0, 7, 7)
  $v = New-Object System.Windows.Forms.Label
  $v.Text = '0'
  $v.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 17, [System.Drawing.FontStyle]::Bold)
  $v.ForeColor = $C_TEXT
  $v.AutoSize = $true
  $v.Location = New-Object System.Drawing.Point(10, 7)
  $c = New-Object System.Windows.Forms.Label
  $c.Text = $caption
  $c.Font = $F_UI_SM
  $c.ForeColor = $C_MUTED
  $c.AutoSize = $true
  $c.Location = New-Object System.Drawing.Point(10, 36)
  $p.Controls.Add($v)
  $p.Controls.Add($c)
  return @($p, $v)
}
$sPair = New-SideStat '已选账号'
$sideStats.Controls.Add($sPair[0], 0, 0); $sideAccVal = $sPair[1]
$sPair = New-SideStat '视频总数'
$sideStats.Controls.Add($sPair[0], 1, 0); $sideVidVal = $sPair[1]
$sPair = New-SideStat '已完成'
$sideStats.Controls.Add($sPair[0], 0, 1); $sideDoneVal = $sPair[1]
$sPair = New-SideStat '失败'
$sideStats.Controls.Add($sPair[0], 1, 1); $sideFailVal = $sPair[1]
$side.Controls.Add($sideStats)

$sideProgCap = New-Object System.Windows.Forms.Label
$sideProgCap.Text = '执行进度'
$sideProgCap.Font = $F_UI_SM
$sideProgCap.ForeColor = $C_MUTED
$sideProgCap.AutoSize = $true
$sideProgCap.Location = New-Object System.Drawing.Point(18, 244)
$side.Controls.Add($sideProgCap)

$sidePct = New-Object System.Windows.Forms.Label
$sidePct.Text = '0%'
$sidePct.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 10, [System.Drawing.FontStyle]::Bold)
$sidePct.ForeColor = $C_ACCENT
$sidePct.AutoSize = $true
$sidePct.Location = New-Object System.Drawing.Point(238, 242)
$side.Controls.Add($sidePct)

$sideTrack = New-Object System.Windows.Forms.Panel
$sideTrack.Location = New-Object System.Drawing.Point(18, 266)
$sideTrack.Size = New-Object System.Drawing.Size(264, 6)
$sideTrack.BackColor = (New-Color 32 43 60)
$sideBarFill = New-Object System.Windows.Forms.Panel
$sideBarFill.Location = New-Object System.Drawing.Point(0, 0)
$sideBarFill.Size = New-Object System.Drawing.Size(0, 6)
$sideBarFill.BackColor = $C_ACCENT
$sideTrack.Controls.Add($sideBarFill)
$side.Controls.Add($sideTrack)

$sideStart = New-FlatButton '▶  开始执行' $C_ACCENT ([System.Drawing.Color]::White)
$sideStart.Dock = 'None'
$sideStart.Location = New-Object System.Drawing.Point(18, 292)
$sideStart.Size = New-Object System.Drawing.Size(264, 44)
$sideStart.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 10, [System.Drawing.FontStyle]::Bold)
$side.Controls.Add($sideStart)

$sidePreview = New-FlatButton '预览计划 · 不发布' $C_PANEL $C_TEXT
$sidePreview.Dock = 'None'
$sidePreview.Location = New-Object System.Drawing.Point(18, 344)
$sidePreview.Size = New-Object System.Drawing.Size(264, 36)
$side.Controls.Add($sidePreview)

$sideSync = New-FlatButton '刷新微信账号' $C_PANEL $C_ACCENT
$sideSync.Dock = 'None'
$sideSync.Location = New-Object System.Drawing.Point(18, 388)
$sideSync.Size = New-Object System.Drawing.Size(264, 36)
$side.Controls.Add($sideSync)

$sideBoard = New-FlatButton '打开数据看板' $C_PANEL $C_TEXT
$sideBoard.Dock = 'None'
$sideBoard.Location = New-Object System.Drawing.Point(18, 432)
$sideBoard.Size = New-Object System.Drawing.Size(264, 36)
$side.Controls.Add($sideBoard)

$sideWxPanel = New-Object System.Windows.Forms.Panel
$sideWxPanel.Location = New-Object System.Drawing.Point(18, 560)
$sideWxPanel.Size = New-Object System.Drawing.Size(264, 58)
$sideWxPanel.BackColor = $C_PANEL
$sideWxDot = New-Object System.Windows.Forms.Label
$sideWxDot.Text = '●'
$sideWxDot.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 10)
$sideWxDot.ForeColor = $C_POS
$sideWxDot.AutoSize = $true
$sideWxDot.Location = New-Object System.Drawing.Point(11, 18)
$sideWxTitle = New-Object System.Windows.Forms.Label
$sideWxTitle.Text = '微信：已登录'
$sideWxTitle.Font = $F_UI
$sideWxTitle.ForeColor = $C_TEXT
$sideWxTitle.AutoSize = $false
$sideWxTitle.Size = New-Object System.Drawing.Size(220, 20)
$sideWxTitle.AutoEllipsis = $true
$sideWxTitle.Location = New-Object System.Drawing.Point(28, 10)
$sideWxSub = New-Object System.Windows.Forms.Label
$sideWxSub.Text = '快捷登录 · 会话正常'
$sideWxSub.Font = $F_UI_SM
$sideWxSub.ForeColor = $C_MUTED
$sideWxSub.AutoSize = $true
$sideWxSub.Location = New-Object System.Drawing.Point(28, 31)
$sideWxPanel.Controls.Add($sideWxDot)
$sideWxPanel.Controls.Add($sideWxTitle)
$sideWxPanel.Controls.Add($sideWxSub)
$side.Controls.Add($sideWxPanel)

$sideFoot = New-Object System.Windows.Forms.Label
$sideFoot.Text = 'v2026.11.23.3  ·  UI-A  ·  本地运行'
$sideFoot.Font = $F_UI_SM
$sideFoot.ForeColor = $C_MUTED
$sideFoot.AutoSize = $true
$sideFoot.Location = New-Object System.Drawing.Point(18, 634)
$side.Controls.Add($sideFoot)

function Update-SidePanel {
  try {
    $accounts = @($script:Plan).Count
    $videos = 0
    foreach ($p in @($script:Plan)) { $videos += @($p.Videos).Count }
    $selected = 0; $done = 0; $fail = 0
    foreach ($row in $grid.Rows) {
      try { if ([bool]$row.Cells[0].Value) { $selected++ } } catch {}
      try {
        $st = [string]$row.Cells[3].Value
        if ($st -match '成功|完成|已发|已发表|已安排') { $done++ }
        if ($st -match '失败') { $fail++ }
      } catch {}
    }
    $sideAccVal.Text = [string]$selected
    $sideVidVal.Text = [string]$videos
    $sideDoneVal.Text = [string]$done
    $sideFailVal.Text = [string]$fail
    $pct = if ($selected -gt 0) { [int](100 * $done / $selected) } else { 0 }
    if ($pct -lt 0) { $pct = 0 }; if ($pct -gt 100) { $pct = 100 }
    $sidePct.Text = "$pct%"
    $sideBarFill.Width = [int](264 * $pct / 100)
    $sideWxTitle.Text = ($envBadge.Text -replace '^微信：', '微信 ')
    if ($envBadge.Text -match '已登录') { $sideWxDot.ForeColor = $C_POS; $sideWxSub.Text = '快捷登录 · 会话正常' }
    elseif ($envBadge.Text -match '未登录|未检查|异常|未知') { $sideWxDot.ForeColor = $C_NEG; $sideWxSub.Text = '请先检查微信状态' }
    else { $sideWxDot.ForeColor = $C_ACCENT2; $sideWxSub.Text = '会话状态待确认' }
    if ($statusLabel.Text -match '已载入微信账号缓存') { $sideStatus.Text = '账号缓存已载入 · 微信未变更' } elseif ($statusLabel.Text) { $st = [string]$statusLabel.Text; if ($st.Length -gt 28) { $st = $st.Substring(0,28) + '…' }; $sideStatus.Text = $st }
  } catch {}
}

$sideStart.Add_Click({ if ($btnStart.Enabled) { $btnStart.PerformClick() } })
$sidePreview.Add_Click({ $chkDry.Checked = $true; if ($btnStart.Enabled) { $btnStart.PerformClick() } })
$sideSync.Add_Click({ if ($btnSync.Enabled) { $btnSync.PerformClick() } })
$sideBoard.Add_Click({ $btnBoard.PerformClick() })

# 用两列 shell 承载原来的主界面 + 右侧概览
$shell = New-Object System.Windows.Forms.TableLayoutPanel
$shell.Dock = 'Fill'
$shell.ColumnCount = 2
$shell.RowCount = 1
$shell.BackColor = $C_BG
$shell.ColumnStyles.Add((New-Object System.Windows.Forms.ColumnStyle([System.Windows.Forms.SizeType]::Percent, 100))) | Out-Null
$shell.ColumnStyles.Add((New-Object System.Windows.Forms.ColumnStyle([System.Windows.Forms.SizeType]::Absolute, 300))) | Out-Null
$root.Dock = 'Fill'
$shell.Controls.Add($root, 0, 0)
$shell.Controls.Add($side, 1, 0)
$form.Controls.Add($shell)


# ================= 逻辑 =================
function Get-KnownAccountNames {
  $names = @()
  try {
    $workspace = $script:DataWorkspace
    $summary = Join-Path $workspace '视频号复盘\data-summary.json'
    if (Test-Path -LiteralPath $summary) {
      $data = Get-Content -LiteralPath $summary -Raw -Encoding UTF8 | ConvertFrom-Json
      $names = @($data.accounts | ForEach-Object { $_.name })
    }
  } catch {}
  $accountFile = Join-Path $PSScriptRoot 'accounts.txt'
  if (Test-Path -LiteralPath $accountFile) { $names += @(Get-Content -LiteralPath $accountFile -Encoding UTF8 | ForEach-Object { $_.Trim() } | Where-Object { $_ -and -not $_.StartsWith('#') }) }
  # 微信里实际已接入的视频号（可能比 accounts.txt / 历史数据多），
  # 也要算作“已接入账号”，否则新号会被目录层级校验误判成“选错目录”。
  try {
    $wa = Join-Path $script:DataWorkspace 'wechat-accounts.json'
    if (Test-Path -LiteralPath $wa) {
      $list = Get-Content -LiteralPath $wa -Raw -Encoding UTF8 | ConvertFrom-Json
      $names += @($list | Where-Object { -not $_.removed } | ForEach-Object { $_.name })
    }
  } catch {}
  # 已采集过的账号目录
  try {
    $sph = Join-Path $script:DataWorkspace '.data\sph'
    if (Test-Path -LiteralPath $sph) {
      $names += @(Get-ChildItem -LiteralPath $sph -Directory | ForEach-Object { $_.Name })
    }
  } catch {}
  return @($names | Where-Object { $_ } | Select-Object -Unique)
}

function Resolve-BatchRoot([string]$rootPath) {
  $cur = $rootPath
  $known = @(Get-KnownAccountNames)
  for ($i = 0; $i -lt 3; $i++) {
    $dirs = @(Get-ChildItem -LiteralPath $cur -Directory -ErrorAction SilentlyContinue)
    $files = @(Get-ChildItem -LiteralPath $cur -File -Filter '*.mp4' -ErrorAction SilentlyContinue)
    if ($dirs.Count -ne 1 -or $files.Count -gt 0) { break }
    $childName = $dirs[0].Name -replace '^\d+_', ''
    if ($known.Count -eq 0 -or $known -contains $childName) { break }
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

function Get-Plan([string]$rootPath) {
  $result = @()
  if (-not (Test-Path -LiteralPath $rootPath)) { return $result }
  foreach ($dir in (Get-ChildItem -LiteralPath $rootPath -Directory -ErrorAction SilentlyContinue | Sort-Object Name)) {
    $name = $dir.Name -replace '^\d+_', ''
    $videos = @()
    $direct = @(Get-ChildItem -LiteralPath $dir.FullName -File -Filter '*.mp4' -ErrorAction SilentlyContinue)
    if ($direct.Count -gt 0) {
      $videos += $dir.FullName
    } else {
      foreach ($sub in (Get-ChildItem -LiteralPath $dir.FullName -Directory -ErrorAction SilentlyContinue | Sort-Object Name)) {
        $mp4 = @(Get-ChildItem -LiteralPath $sub.FullName -File -Filter '*.mp4' -ErrorAction SilentlyContinue)
        if ($mp4.Count -gt 0) { $videos += $sub.FullName }
      }
    }
    if ($videos.Count -gt 0) {
      $result += [pscustomobject]@{ Name = $name; Dir = $dir.FullName; Videos = $videos }
    }
  }
  return $result
}

function Scan-Accounts([string]$rootPath) {
  $resolved = Resolve-BatchRoot $rootPath
  if ($resolved -ne $rootPath) {
    $pathBox.Text = $resolved
    $rootPath = $resolved
  }
  $script:Plan = @(Get-Plan $rootPath)
  $script:ItemsByName = @{}
  $grid.Rows.Clear()
  $totalVideos = 0
  foreach ($acct in $script:Plan) {
    $idx = $grid.Rows.Add($true, $acct.Name, [string]$acct.Videos.Count, '待执行', $acct.Dir)
    $script:ItemsByName[$acct.Name] = $grid.Rows[$idx]
    $totalVideos += $acct.Videos.Count
  }
  if ($script:Plan.Count -eq 0) {
    $statusLabel.Text = '没有识别到账号：请确认目录下是 <账号名>\<视频目录>\*.mp4 或 <账号名>\成片.mp4'
    $statusLabel.ForeColor = $C_NEG
  } else {
    $titleLike = @($script:Plan | Where-Object { $_.Name.Length -gt 22 -or $_.Name -match '[?？!！,，。;；]' })
    $knownNames = @(Get-KnownAccountNames)
    $rootLeaf = (Split-Path $resolved -Leaf) -replace '^\d+_', ''
    $knownMatch = @($script:Plan | Where-Object { $knownNames -contains $_.Name })
    $warning = $null
    if ($knownNames.Count -gt 0 -and ($knownNames -contains $rootLeaf)) {
      $warning = "你选中的是账号文件夹「$rootLeaf」，请选择它的上一级批次目录（包含各账号文件夹）。"
    } elseif ($knownNames.Count -gt 0 -and $knownMatch.Count -eq 0) {
      $warning = "识别到的账号都不在本机已接入账号里，可能选错了目录层级。请选择包含各账号文件夹的批次根目录；新账号请先点「刷新微信账号」。"
    } elseif ($titleLike.Count -eq $script:Plan.Count) {
      $warning = "识别到的名称更像视频标题（比如：$($titleLike[0].Name)），可能选到了账号/视频文件夹。"
    }
    if ($warning) {
      $statusLabel.Text = $warning
      $statusLabel.ForeColor = $C_NEG
      if (-not $SelfTest) {
        [System.Windows.Forms.MessageBox]::Show($warning + "`n`n当前识别到：$($script:Plan[0].Name)", '媒体工作台', 'OK', 'Warning') | Out-Null
      }
    } else {
      $statusLabel.Text = "识别到 $($script:Plan.Count) 个账号，共 $totalVideos 条视频；已全部勾选，可取消不需要的账号"
      $statusLabel.ForeColor = $C_POS
    }
  }
}

function Append-Log([string]$text) {
  if ([string]::IsNullOrEmpty($text)) { return }
  # 日志区只保留最近约 40 万字，避免长批次越跑越卡（完整日志在 logs 目录）
  if ($logBox.TextLength -gt 400000) {
    $logBox.Select(0, 200000); $logBox.SelectedText = '…（较早的日志已从界面移除，完整内容见日志文件）' + "`r`n"
  }
  $logBox.AppendText($text + "`r`n")
  $logBox.SelectionStart = $logBox.TextLength
  $logBox.ScrollToCaret()
}

function Update-EnvCheck([switch]$UseCached) {
  if ($script:EnvChecking) { return }
  $script:EnvChecking = $true
  try {
    $lines = @()
    try {
      if ($UseCached -and $script:StartupEnvLines) { $lines = @($script:StartupEnvLines) }
      else { $lines = @(& (Join-Path $PSScriptRoot 'check-environment.ps1') -Quiet -PassThru) }
    } catch {
      $msg = (@($_.Exception.Message -split "`n") | Where-Object { $_ } | Select-Object -First 1)
      $envBadge.Text = '环境：检查未通过'
      $envBadge.ForeColor = $C_NEG
      $statusLabel.Text = '环境检查未通过：' + $msg
      $statusLabel.ForeColor = $C_NEG
      Append-Log ('[环境检查] 未通过：' + $msg)
      return
    }
    if ($lines.Count -gt 0) {
      Append-Log '================ 环境检查 ================'
      foreach ($line in $lines) { Append-Log ([string]$line) }
      Append-Log '=========================================='
    }
    $envWarn = @($lines | Where-Object { ([string]$_) -match '^(警告|失败)' -or ([string]$_) -match '未发现微信快捷登录端口|未检测到微信主窗口' })
    $loginOk = @($lines | Where-Object { ([string]$_) -match '微信已登录' }).Count -gt 0
    $portOk = @($lines | Where-Object { ([string]$_) -match '快捷登录端口在监听' }).Count -gt 0
    $notLogin = @($lines | Where-Object { ([string]$_) -match '停在登录界面|尚未登录' }).Count -gt 0
    $iconic = @($lines | Where-Object { ([string]$_) -match '最小化/托盘' }).Count -gt 0

    if ($loginOk -and $portOk -and -not $iconic) { $envBadge.Text = '微信：已登录 · 端口正常'; $envBadge.ForeColor = $C_POS }
    elseif ($loginOk -and $iconic) { $envBadge.Text = '微信：已登录 · 窗口最小化'; $envBadge.ForeColor = $C_ACCENT2 }
    elseif ($loginOk) { $envBadge.Text = '微信：已登录 · 端口异常'; $envBadge.ForeColor = $C_NEG }
    elseif ($notLogin) { $envBadge.Text = '微信：未登录'; $envBadge.ForeColor = $C_NEG }
    else { $envBadge.Text = '微信：状态未知'; $envBadge.ForeColor = $C_MUTED }

    if ($envWarn.Count -gt 0) {
      $statusLabel.Text = '环境检查有提示：' + (([string]$envWarn[0]) -replace '^(警告|提示)：', '')
      $statusLabel.ForeColor = $C_NEG
    } elseif ($iconic) {
      $statusLabel.Text = '提醒：微信窗口已最小化，登录前请恢复微信主窗口（最小化时可能不弹授权窗）'
      $statusLabel.ForeColor = $C_ACCENT2
    } elseif ($loginOk) {
      $statusLabel.Text = '环境检查通过：微信已登录，快捷登录端口正常'
      $statusLabel.ForeColor = $C_POS
    } else {
      $statusLabel.Text = '环境检查通过（微信状态未知，登录前请确认微信已登录）'
      $statusLabel.ForeColor = $C_MUTED
    }
  } finally {
    $script:EnvChecking = $false
  }
}

$btnEnvCheck.Add_Click({ Update-EnvCheck })

function Set-AccountStatus([string]$name, [string]$status, [System.Drawing.Color]$color) {
  if ($script:ItemsByName.ContainsKey($name)) {
    $row = $script:ItemsByName[$name]
    $row.Cells[3].Value = $status
    $row.DefaultCellStyle.ForeColor = $color
  }
}

function Read-NewLog {
  if (-not $script:LogFile -or -not (Test-Path -LiteralPath $script:LogFile)) { return }
  try {
    # 按字节偏移增量读取（以前每 0.8 秒把整个日志文件重读一遍，批次越长越卡）；只消费到最后一个换行，避免截断半个汉字
    $fs = [System.IO.File]::Open($script:LogFile, 'Open', 'Read', 'ReadWrite')
    $newText = ''
    try {
      $len = $fs.Length
      if ($len -lt $script:ReadOffset) { $script:ReadOffset = 0 }
      if ($len -gt $script:ReadOffset) {
        [void]$fs.Seek($script:ReadOffset, 'Begin')
        $buf = New-Object byte[] ([int]($len - $script:ReadOffset))
        $n = $fs.Read($buf, 0, $buf.Length)
        $end = [Array]::LastIndexOf($buf, [byte]10, $n - 1)
        if ($end -ge 0) {
          $start = 0
          if ($script:ReadOffset -eq 0 -and $n -ge 3 -and $buf[0] -eq 0xEF -and $buf[1] -eq 0xBB -and $buf[2] -eq 0xBF) { $start = 3 }
          $newText = [System.Text.Encoding]::UTF8.GetString($buf, $start, $end + 1 - $start)
          $script:ReadOffset += ($end + 1)
        }
      }
    } finally { $fs.Close() }
    if ($newText) {
      Append-Log $newText.TrimEnd()
      foreach ($line in ($newText -split "`r?`n")) {
        if ($line -match 'QR_LOGIN_REQUIRED' -and -not $script:QrNoticeShown) {
          $script:QrNoticeShown = $true
          [System.Windows.Forms.MessageBox]::Show("快捷登录不可用，已自动切换为扫码登录。`n`n请用手机微信扫描 Edge 窗口里的二维码；扫码登录后程序会自动继续发布。`n`n如果看不到 Edge 窗口，请在任务栏点一下「视频号助手」。", '需要扫码登录', 'OK', 'Information') | Out-Null
        }
        if ($line -match '(?:账号|只采集)：([^=]+?)\s*=') {
          $script:CurrentAccount = $Matches[1].Trim()
          Set-AccountStatus $script:CurrentAccount '登录/选号中' $C_ACCENT2
        } elseif ($line -match '发表第') {
          if ($script:CurrentAccount) { Set-AccountStatus $script:CurrentAccount '发表中…' $C_ACCENT }
        } elseif ($line -match '采集视频数据') {
          if ($script:CurrentAccount) { Set-AccountStatus $script:CurrentAccount '采集数据中…' $C_ACCENT2 }
        } elseif ($line -match '采集完成') {
          if ($script:CurrentAccount) { Set-AccountStatus $script:CurrentAccount '已完成' $C_POS }
        } elseif ($line -match '账号完成：(.+)') {
          $name = $Matches[1].Trim()
          Set-AccountStatus $name '已完成' $C_POS
        } elseif ($line -match '发表失败|登录/选号失败|登录失败，跳过|执行中止') {
          if ($script:CurrentAccount) { Set-AccountStatus $script:CurrentAccount '失败' $C_NEG }
        }
      }
    }
  } catch {}
}

function Get-EngineResult {
  if (-not $script:LogFile -or -not (Test-Path -LiteralPath $script:LogFile)) { return $null }
  try {
    $lines = Get-Content -LiteralPath $script:LogFile -Encoding UTF8
    for ($i = $lines.Count - 1; $i -ge 0; $i--) {
      if ($lines[$i] -match 'RESULT_JSON:\s*(\{.*\})\s*$') {
        try { return ($Matches[1] | ConvertFrom-Json) } catch { return $null }
      }
    }
  } catch {}
  return $null
}

function Close-SphBrowser {
  try {
    $root = Join-Path $PSScriptRoot '.browser'
    if (-not (Test-Path -LiteralPath $root)) { return }
    foreach ($dir in @(Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue)) {
      $portFile = Join-Path $dir.FullName 'DevToolsActivePort'
      if (Test-Path -LiteralPath $portFile) {
        $port = 0
        try { $port = [int](Get-Content -LiteralPath $portFile -TotalCount 1 -ErrorAction Stop) } catch { $port = 0 }
        if ($port -gt 0) {
          foreach ($line in (& netstat.exe -ano -p tcp 2>$null)) {
            if ($line -notmatch 'LISTENING') { continue }
            if ($line -notmatch (':' + $port + '\s')) { continue }
            $f = @($line.Trim() -split '\s+')
            if ($f.Count -ge 5 -and [int]$f[4] -gt 0) { $tk = Start-Process -FilePath taskkill.exe -ArgumentList @('/PID', [int]$f[4], '/T', '/F') -PassThru -WindowStyle Hidden; if (-not $tk.WaitForExit(4000)) { try { $tk.Kill() } catch {}; Stop-Process -Id ([int]$f[4]) -Force -ErrorAction SilentlyContinue } }
            break
          }
        }
      }
    }
  } catch {}
}

function Finish-Run([int]$code) {
  $script:Timer.Stop()
  Read-NewLog
  $btnStart.Enabled = $true
  $btnStop.Enabled = $false
  $res = Get-EngineResult
  if ($res) {
    if ($res.accounts) {
      foreach ($a in $res.accounts) {
        if ($a.status -eq 'success') { Set-AccountStatus $a.name '已完成' $C_POS }
        elseif ($a.status -eq 'partial') { Set-AccountStatus $a.name '部分完成（采集失败）' $C_NEG }
        else { Set-AccountStatus $a.name ('失败：' + $a.reason) $C_NEG }
      }
    }
    if ($res.dryrun -and $res.ok) {
      $statusLabel.Text = "预览完成：计划 $($res.planned) 个账号（未发布、未采集）"
      $statusLabel.ForeColor = $C_POS
    } elseif ($res.ok) {
      $statusLabel.Text = "执行完成：成功 $($res.success)/$($res.total) 个账号"
      $statusLabel.ForeColor = $C_POS
    } else {
      $reason = ''
      if ($res.error) { $reason = $res.error }
      elseif ($res.failed -and @($res.failed).Count -gt 0) { $reason = "$($res.failed[0].name)：$($res.failed[0].reason)" }
      $statusLabel.Text = "执行未完全成功：成功 $($res.success)，部分 $($res.partial)，失败 $(@($res.failed).Count)"
      $statusLabel.ForeColor = $C_NEG
      $detail = "执行结束，但没有全部成功。`n`n成功：$($res.success)`n部分完成：$($res.partial)`n失败：$(@($res.failed).Count)"
      if ($reason) { $detail += "`n原因：$reason" }
      $detail += "`n`n详细日志：$($script:LogFile)"
      [System.Windows.Forms.MessageBox]::Show($detail, '媒体工作台') | Out-Null
    }
  } else {
    $map = @{ 0 = '执行完成'; 1 = '预检或程序异常（见日志）'; 2 = '发表失败'; 3 = '登录/选号失败'; 4 = '部分采集失败'; 5 = '看板重建失败' }
    $text = $map[[int]$code]
    if (-not $text) { $text = "执行结束（退出码 $code）" }
    $statusLabel.Text = $text
    $statusLabel.ForeColor = $(if ($code -eq 0) { $C_POS } else { $C_NEG })
    if ($code -ne 0) {
      [System.Windows.Forms.MessageBox]::Show("$text`n`n详细日志：$($script:LogFile)", '媒体工作台') | Out-Null
    }
  }
}

function Get-WeChatSignature {
  try {
    $ps = @(Get-Process Weixin -ErrorAction SilentlyContinue)
    if ($ps.Count -eq 0) { return 'none' }
    $first = $ps | Sort-Object StartTime | Select-Object -First 1
    return ('' + $first.StartTime.ToUniversalTime().Ticks + '|' + $first.Path)
  } catch { return 'unknown' }
}
function Get-AccountCacheMetaPath { return (Join-Path $script:DataWorkspace 'wechat-accounts.meta.json') }
function Save-AccountCacheMeta {
  try { $meta=[pscustomobject]@{signature=(Get-WeChatSignature); savedAt=(Get-Date).ToString('o')}; $meta|ConvertTo-Json|Set-Content -LiteralPath (Get-AccountCacheMetaPath) -Encoding UTF8 } catch {}
}
function Test-AccountCacheFresh {
  $cache=Join-Path $script:DataWorkspace 'wechat-accounts.json'
  if(-not(Test-Path -LiteralPath $cache)){return $false}
  $mp=Get-AccountCacheMetaPath
  if(-not(Test-Path -LiteralPath $mp)){return $false}
  try { $m=Get-Content -LiteralPath $mp -Raw -Encoding UTF8|ConvertFrom-Json; return ($m.signature -eq (Get-WeChatSignature)) } catch { return $false }
}

function Load-KnownAccounts {
  $script:Plan = @()
  $script:ItemsByName = @{}
  $grid.Rows.Clear()
  $workspace = $script:DataWorkspace
  $summary = Join-Path $workspace '视频号复盘\data-summary.json'
  $loaded = $false
  $cache = Join-Path $workspace 'wechat-accounts.json'
  if (Test-Path -LiteralPath $cache) {
    foreach ($a in (Get-Content -LiteralPath $cache -Raw -Encoding UTF8 | ConvertFrom-Json)) {
      if ($a.removed) { continue }
      $operator = $a.role -eq '运营者'
      if (-not $operator -and -not $chkAdmins.Checked) { continue }
      $idx = $grid.Rows.Add($operator, $a.name, '—', '待采集', $a.role)
      $script:ItemsByName[$a.name]=$grid.Rows[$idx]
      $script:Plan += [pscustomobject]@{Name=$a.name; Dir=''; Videos=@()}
    }
    $statusLabel.Text="已显示 $($script:Plan.Count) 个微信账号，可勾选后采集"
    return
  }
  if (Test-Path -LiteralPath $summary) {
    try { $data = Get-Content -LiteralPath $summary -Raw -Encoding UTF8 | ConvertFrom-Json } catch { $data = $null }
    if ($data -and $data.accounts) {
      foreach ($a in $data.accounts) {
        $idx = $grid.Rows.Add($true, $a.name, [string]$a.works, '待采集', "已接入账号 · $($a.days) 个采集日")
        $script:ItemsByName[$a.name] = $grid.Rows[$idx]
        $script:Plan += [pscustomobject]@{ Name = $a.name; Dir = ''; Videos = @() }
      }
      $loaded = $true
    }
  }
  if (-not $loaded) {
    $sph = Join-Path $workspace '.data\sph'
    if (Test-Path -LiteralPath $sph) {
      foreach ($d in (Get-ChildItem -LiteralPath $sph -Directory -ErrorAction SilentlyContinue | Sort-Object Name)) {
        $idx = $grid.Rows.Add($true, $d.Name, '—', '待采集', $d.FullName)
        $script:ItemsByName[$d.Name] = $grid.Rows[$idx]
        $script:Plan += [pscustomobject]@{ Name = $d.Name; Dir = ''; Videos = @() }
      }
    }
  }
  foreach ($name in (Get-KnownAccountNames)) {
    if (-not $script:ItemsByName.ContainsKey($name)) {
      $idx = $grid.Rows.Add($true, $name, '—', '待采集', '手动配置账号')
      $script:ItemsByName[$name] = $grid.Rows[$idx]
      $script:Plan += [pscustomobject]@{ Name=$name; Dir=''; Videos=@() }
    }
  }
  if ($script:Plan.Count -eq 0) {
    $statusLabel.Text = '暂无账号：请先点「刷新微信账号」从微信读取，或选择素材批次目录识别账号'
    $statusLabel.ForeColor = $C_NEG
  } else {
    $statusLabel.Text = "已接入 $($script:Plan.Count) 个视频号账号；勾选后直接登录采集，不需要素材目录"
    $statusLabel.ForeColor = $C_POS
  }
}

function Set-UiMode {
  $chkDraft.Visible = -not $rbCollect.Checked
  $chkSched.Visible = $chkDraft.Visible
  $chkAdmins.Visible = $rbCollect.Checked
  if ($rbCollect.Checked) {
    $lblPath.Text = '账号来源'
    $pathBox.Text = '— 只采集模式：直接选已接入账号 —'
    $pathBox.Enabled = $false
    $btnBrowse.Enabled = $false
    $btnScan.Text = '读取微信账号'
$listTitle.Text = '视频号账号　·　勾选要处理的账号'
    Load-KnownAccounts
    Update-SidePanel
  } else {
    $lblPath.Text = '素材目录'
    if ($pathBox.Text -like '—*') { $pathBox.Text = '' }
    $pathBox.Enabled = $true
    $btnBrowse.Enabled = $true
    $btnScan.Text = '识别账号'
$listTitle.Text = '视频号账号　·　勾选要处理的账号'
    $grid.Rows.Clear()
    $script:Plan = @()
    $script:ItemsByName = @{}
    $statusLabel.Text = '就绪：请选择素材目录，点击“识别账号”'
    $statusLabel.ForeColor = $C_MUTED
  }
}
$rbPublish.Add_CheckedChanged({ if ($rbPublish.Checked) { Set-UiMode } })
$rbCollect.Add_CheckedChanged({ if ($rbCollect.Checked) { Set-UiMode } })

$btnBrowse.Add_Click({
  $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
  $dlg.Description = '选择素材批次目录（例如 E:\发布视频\2026-11-17批次）'
  $dlg.ShowNewFolderButton = $false
  if ($pathBox.Text -and (Test-Path -LiteralPath $pathBox.Text)) { $dlg.SelectedPath = $pathBox.Text }
  if ($dlg.ShowDialog() -eq 'OK') {
    $pathBox.Text = $dlg.SelectedPath
    Scan-Accounts $dlg.SelectedPath
  }
})

$btnScan.Add_Click({
  if ($rbCollect.Checked) {
    if ($script:Proc -and -not $script:Proc.HasExited) { return }
    $btnStart.Enabled=$false; $btnScan.Enabled=$false
    $statusLabel.Text='正在通过微信读取账号列表…'; $form.Refresh()
    try {
      $arguments='-NoProfile -ExecutionPolicy Bypass -File "'+$script:Engine+'" -ReadAccounts -NoPause -Workspace "'+$script:DataWorkspace+'"'
      $script:LogFile=Join-Path $PSScriptRoot ('logs\accounts-'+(Get-Date -Format yyyyMMdd-HHmmss)+'.log')
      $script:ReadOffset=0
      $arguments += ' -LogFile "'+$script:LogFile+'"'
      $reader=Start-Process $script:WinPS -ArgumentList $arguments -WindowStyle Hidden -PassThru
      while (-not $reader.HasExited) { Read-NewLog; [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 500 }
      Read-NewLog
      if ($reader.ExitCode -ne 0) { throw '读取微信账号失败，请查看日志。' }
      Load-KnownAccounts
    Update-SidePanel
    } catch { $statusLabel.Text=$_.Exception.Message }
    finally { $btnStart.Enabled=$true; $btnScan.Enabled=$true }
    return
  }
  $p = $pathBox.Text.Trim()
  if (-not (Test-Path -LiteralPath $p)) {
    $statusLabel.Text = '目录不存在，请重新选择'
    $statusLabel.ForeColor = $C_NEG
    return
  }
  Scan-Accounts $p
})

# 前置工作：从微信实时读取账号列表，刷新 workspace\wechat-accounts.json 缓存。
# 新加了视频号之后，先点这个，再“识别账号”，就不会再出现“账号都不在本机已接入账号里”。
$btnSync.Add_Click({
  if ($script:Proc -and -not $script:Proc.HasExited) { return }
  $btnStart.Enabled=$false; $btnScan.Enabled=$false; $btnSync.Enabled=$false
  $statusLabel.Text='正在通过微信读取账号列表（需要微信已登录，约 30-40 秒）…'
  $statusLabel.ForeColor = $C_ACCENT2
  $form.Refresh()
  try {
    $arguments='-NoProfile -ExecutionPolicy Bypass -File "'+$script:Engine+'" -ReadAccounts -NoPause -Workspace "'+$script:DataWorkspace+'"'
    $script:LogFile=Join-Path $PSScriptRoot ('logs\accounts-'+(Get-Date -Format yyyyMMdd-HHmmss)+'.log')
    $script:ReadOffset=0
    $arguments += ' -LogFile "'+$script:LogFile+'"'
    $reader=Start-Process $script:WinPS -ArgumentList $arguments -WindowStyle Hidden -PassThru
    while (-not $reader.HasExited) { Read-NewLog; [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 500 }
    Read-NewLog
    if ($reader.ExitCode -ne 0) { throw '读取微信账号失败：请确认微信已登录（不是停在登录页）后重试，详见日志。' }
    Load-KnownAccounts
    Update-SidePanel
    Save-AccountCacheMeta
    Update-SidePanel
    $statusLabel.Text = "已从微信读取 $($script:Plan.Count) 个账号，并已写入缓存；现在可以「识别账号」了"
    $statusLabel.ForeColor = $C_POS
  } catch {
    $statusLabel.Text = $_.Exception.Message
    $statusLabel.ForeColor = $C_NEG
  } finally {
    $btnStart.Enabled=$true; $btnScan.Enabled=$true; $btnSync.Enabled=$true
  }
})

function Build-RunArgs([bool]$collectOnly, [string]$batchPath, [string[]]$names) {
  $argText = '-NoProfile -ExecutionPolicy Bypass -File "' + $script:Engine + '"'
  $argText += ' -Workspace "' + $script:DataWorkspace + '"'
  if ($collectOnly) {
    $argText += ' -CollectOnly -Accounts "' + ($names -join ',') + '"'
  } else {
    $argText += ' -BatchRoot "' + $batchPath + '" -OnlyAccounts "' + ($names -join ',') + '"'
  }
  if (-not $collectOnly -and $chkSkip.Checked) { $argText += ' -SkipCollect' }
  if ($chkDry.Checked) { $argText += ' -DryRun' }
  if ($chkSwitch.Checked) { $argText += ' -SwitchInSession' }
  if (-not $collectOnly -and $chkDraft.Checked) { $argText += ' -Mode draft' }
  elseif (-not $collectOnly -and -not $chkSched.Checked) { $argText += ' -AllPublish' }
  if ($chkOpen.Checked) { $argText += ' -OpenDashboard' }
  if ($chkDSH.Checked) { $argText += ' -StartDSH' }
  if (-not $chkClose.Checked) { $argText += ' -KeepBrowser' }
  $argText += ' -Yes -NoPause'
  $argText += ' -LogFile "' + $script:LogFile + '"'
  return $argText
}

$btnStart.Add_Click({
  if ($script:Proc -and -not $script:Proc.HasExited) { return }
  $collectOnly = $rbCollect.Checked
  $p = $pathBox.Text.Trim()
  if (-not $collectOnly -and -not (Test-Path -LiteralPath $p)) {
    [System.Windows.Forms.MessageBox]::Show('发布模式请先选择有效的素材目录', '媒体工作台') | Out-Null
    return
  }
  $selected = @()
  foreach ($row in $grid.Rows) {
    if ($row.Cells[0].Value -eq $true) { $selected += [string]$row.Cells[1].Value }
  }
  if ($selected.Count -eq 0) {
    [System.Windows.Forms.MessageBox]::Show('请至少勾选一个账号', '媒体工作台') | Out-Null
    return
  }
  $logDir = Join-Path $PSScriptRoot 'logs'
  New-Item -ItemType Directory -Force -Path $logDir | Out-Null
  $script:LogFile = Join-Path $logDir ('gui-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.log')
  $script:ErrFile = $script:LogFile + '.err'
  $script:ReadOffset = 0
  $script:CurrentAccount = ''
  $script:QrNoticeShown = $false
  $logBox.Clear()
  foreach ($row in $grid.Rows) { $row.Cells[3].Value = '待执行'; $row.DefaultCellStyle.ForeColor = $C_TEXT }

  $argText = Build-RunArgs $collectOnly $p $selected

  Append-Log ('> powershell.exe ' + $argText)
  Append-Log ''
  # 引擎会把自己的完整日志写到 -LogFile，GUI 读取该文件（UTF-8），避免中文编码问题
  $script:Proc = Start-Process -FilePath $script:WinPS -ArgumentList $argText -PassThru -WindowStyle Hidden
  $btnStart.Enabled = $false
  $btnStop.Enabled = $true
  $statusLabel.Text = '运行中…'
  $statusLabel.ForeColor = $C_ACCENT2
  $script:Timer.Start()
})

$btnStop.Add_Click({
  if ($script:Proc -and -not $script:Proc.HasExited) {
    # 结束整个执行进程树，避免 Node 子进程在点击停止后继续上传/提交。
    & taskkill.exe /PID $script:Proc.Id /T /F 2>$null | Out-Null
    if ($chkClose.Checked) { Close-SphBrowser }
    $statusLabel.Text = '已停止（已尝试关闭视频号助手窗口；已发表部分不会回滚，请检查浏览器状态）'
    $statusLabel.ForeColor = $C_NEG
  }
  $btnStart.Enabled = $true
  $btnStop.Enabled = $false
  $script:Timer.Stop()
})

# 待核对记录：发表前写入的“未确认”回执。中途停止/断网后，这条文案会被拦住不再重发，需人工核对后清除。
function Get-PendingReceipts {
  $root = Join-Path $script:DataWorkspace 'publish-history'
  $items = @()
  if (-not (Test-Path -LiteralPath $root)) { return $items }
  foreach ($f in @(Get-ChildItem -LiteralPath $root -Recurse -File -Filter 'copy-*.json' -ErrorAction SilentlyContinue)) {
    try { $r = Get-Content -LiteralPath $f.FullName -Raw -Encoding UTF8 | ConvertFrom-Json } catch { continue }
    if ($r.confirmed) { continue }
    $t = ''; try { $t = ([datetime]$r.time).ToLocalTime().ToString('MM-dd HH:mm') } catch {}
    $label = ('{0} · {1} · {2} · {3}' -f $t, $(if ($r.account) { $r.account } else { '(旧记录无账号名)' }), $r.file, $(if ($r.desc) { $r.desc } else { '' }))
    $items += [pscustomobject]@{ Path = $f.FullName; Label = $label }
  }
  return $items
}
$btnPending.Add_Click({
  $script:PendItems = @(Get-PendingReceipts)
  if ($script:PendItems.Count -eq 0) { [System.Windows.Forms.MessageBox]::Show('没有待核对记录。', '媒体工作台') | Out-Null; return }
  $script:PendDlg = New-Object System.Windows.Forms.Form
  $script:PendDlg.Text = '待核对记录（已点发表但未确认结果）'
  $script:PendDlg.ClientSize = New-Object System.Drawing.Size(760, 420)
  $script:PendDlg.StartPosition = 'CenterParent'
  $tipLbl = New-Object System.Windows.Forms.Label
  $tipLbl.Text = '请先到视频号助手「内容管理」核对：确实没有发出去的，勾选后点「清除所选」，下次运行会重新发表；已经发出去的不用管，下次运行会自动识别并跳过。'
  $tipLbl.Dock = 'Top'; $tipLbl.Height = 44; $tipLbl.Padding = New-Object System.Windows.Forms.Padding(8, 6, 8, 0)
  $script:PendClb = New-Object System.Windows.Forms.CheckedListBox
  $script:PendClb.Dock = 'Fill'; $script:PendClb.CheckOnClick = $true
  foreach ($it in $script:PendItems) { [void]$script:PendClb.Items.Add($it.Label) }
  $bar = New-Object System.Windows.Forms.FlowLayoutPanel
  $bar.Dock = 'Bottom'; $bar.Height = 44; $bar.FlowDirection = 'RightToLeft'
  $bDel = New-Object System.Windows.Forms.Button; $bDel.Text = '清除所选'; $bDel.Width = 110; $bDel.Height = 32
  $bClose = New-Object System.Windows.Forms.Button; $bClose.Text = '关闭'; $bClose.Width = 90; $bClose.Height = 32
  $bClose.Add_Click({ $script:PendDlg.Close() })
  $bDel.Add_Click({
    $idx = @($script:PendClb.CheckedIndices)
    if ($idx.Count -eq 0) { return }
    $ok = [System.Windows.Forms.MessageBox]::Show(("确认这 {0} 条都没有发出去？清除后下次运行会重新发表。" -f $idx.Count), '确认清除', 'YesNo', 'Warning')
    if ($ok -ne 'Yes') { return }
    foreach ($i in ($idx | Sort-Object -Descending)) {
      try { Remove-Item -LiteralPath $script:PendItems[$i].Path -Force -ErrorAction Stop; Append-Log ('[待核对] 已清除：' + $script:PendItems[$i].Label) } catch { Append-Log ('[待核对] 清除失败：' + $_.Exception.Message) }
    }
    $script:PendDlg.Close()
  })
  $bar.Controls.AddRange(@($bDel, $bClose))
  $script:PendDlg.Controls.Add($script:PendClb); $script:PendDlg.Controls.Add($bar); $script:PendDlg.Controls.Add($tipLbl)
  [void]$script:PendDlg.ShowDialog($form)
})

$btnBoard.Add_Click({ Start-Process $script:WinPS -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $PSScriptRoot 'open-dashboard.ps1') + '"') -WindowStyle Hidden })
$btnLogs.Add_Click({ $d = Join-Path $PSScriptRoot 'logs'; New-Item -ItemType Directory -Force -Path $d | Out-Null; Start-Process $d })

$script:Timer = New-Object System.Windows.Forms.Timer
$script:Timer.Interval = 800
$script:Timer.Add_Tick({
  Read-NewLog
  Update-SidePanel
  if ($script:Proc -and $script:Proc.HasExited) {
    Finish-Run $script:Proc.ExitCode
  }
})

Add-Type @"
using System;
using System.Runtime.InteropServices;
public class ConsoleHider {
  [DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow();
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
}
"@ -ErrorAction SilentlyContinue
function Hide-ConsoleWindow {
  try {
    $h = [ConsoleHider]::GetConsoleWindow()
    if ($h -ne [IntPtr]::Zero) { [ConsoleHider]::ShowWindow($h, 0) | Out-Null }
  } catch {}
}

if ($StartPath -and (Test-Path -LiteralPath $StartPath)) {
  $pathBox.Text = $StartPath
  Scan-Accounts $StartPath
}

if ($StartMode -eq 'collect') { $rbCollect.Checked = $true }

if ($SelfTest) {
  if ($TestCollect) {
    $rbCollect.Checked = $true
    $pathBox.Text = '— 只采集模式：直接选已接入账号 —'
    $pathBox.Enabled = $false
    $btnBrowse.Enabled = $false
    Load-KnownAccounts
    Update-SidePanel
  }
  if ($TestScan) { Scan-Accounts $TestScan }
  Write-Host ('SELFTEST ok accounts=' + $script:Plan.Count + ' collect=' + $rbCollect.Checked + ' dryrun=' + $chkDry.Checked)
  # ---- 自检：存草稿 / 第二条定时发布 互斥，以及参数拼装 ----
  $script:LogFile = Join-Path $PSScriptRoot 'logs\selftest.log'
  $sample = 'C:\tmp\batch'
  $names = @('账号A', '账号B')
  Write-Host ('SELFTEST default: draft=' + $chkDraft.Checked + ' sched=' + $chkSched.Checked + ' enabled=' + $chkSched.Enabled)
  Write-Host ('SELFTEST args-default: ' + (Build-RunArgs $false $sample $names))
  $chkDraft.Checked = $true
  Write-Host ('SELFTEST draft-on: draft=' + $chkDraft.Checked + ' sched=' + $chkSched.Checked + ' enabled=' + $chkSched.Enabled)
  Write-Host ('SELFTEST args-draft: ' + (Build-RunArgs $false $sample $names))
  $chkDraft.Checked = $false
  Write-Host ('SELFTEST draft-off: draft=' + $chkDraft.Checked + ' sched=' + $chkSched.Checked + ' enabled=' + $chkSched.Enabled)
  $chkSched.Checked = $false
  Write-Host ('SELFTEST allpublish: draft=' + $chkDraft.Checked + ' sched=' + $chkSched.Checked)
  Write-Host ('SELFTEST args-all: ' + (Build-RunArgs $false $sample $names))
  $chkSched.Checked = $true
  Write-Host ('SELFTEST back-to-default: sched=' + $chkSched.Checked + ' draft=' + $chkDraft.Checked)
  $chkSwitch.Checked = $true
  Write-Host ('SELFTEST args-switch: ' + (Build-RunArgs $false $sample $names))
  $chkSwitch.Checked = $false
  Write-Host ('SELFTEST pending-receipts: ' + @(Get-PendingReceipts).Count)
  $form.Dispose()
  exit 0
}

# ---------- 启动时跑一次环境检查：结果显示在日志区与底部状态栏 ----------
if (-not $SelfTest) {
  Update-EnvCheck -UseCached
  $pendingCount = @(Get-PendingReceipts).Count
  if ($pendingCount -gt 0) { Append-Log ("[待核对] 有 $pendingCount 条「已点发表但未确认」的记录，对应文案会被拦住不重发；请点「待核对记录」处理。") }
  if (Test-AccountCacheFresh) {
    Load-KnownAccounts
    Update-SidePanel
    $statusLabel.Text = "已载入微信账号缓存（$($script:Plan.Count) 个）；微信未变更，无需重新登录"
    $statusLabel.ForeColor = $C_POS
  } else {
    $statusLabel.Text = '检测到微信已更换或首次使用，正在自动读取视频号账号…'
    $statusLabel.ForeColor = $C_ACCENT2
    $script:AutoSyncTimer = New-Object System.Windows.Forms.Timer
    $script:AutoSyncTimer.Interval = 800
    $script:AutoSyncTimer.Add_Tick({
      $script:AutoSyncTimer.Stop()
      try { $btnSync.PerformClick() } catch {}
    })
    $script:AutoSyncTimer.Start()
  }
}

Hide-ConsoleWindow
try { Update-SidePanel } catch {}
[System.Windows.Forms.Application]::Run($form)




