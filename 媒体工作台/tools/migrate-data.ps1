# 从旧版「媒体工作台」迁移数据到本版（只复制数据，不覆盖新版程序文件）
# 用法：双击 迁移旧版数据.cmd，选择旧版的「媒体工作台」文件夹
param([string]$OldRoot = '')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$NewRoot = Split-Path -Parent $PSScriptRoot
if (-not $OldRoot) {
  $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
  $dlg.Description = '选择旧版「媒体工作台」文件夹（里面有 workspace 目录）'
  $dlg.ShowNewFolderButton = $false
  if ($dlg.ShowDialog() -ne 'OK') { Write-Host '已取消'; exit 1 }
  $OldRoot = $dlg.SelectedPath
}
$oldWs = Join-Path $OldRoot 'workspace'
$newWs = Join-Path $NewRoot 'workspace'
if (-not (Test-Path -LiteralPath $oldWs)) { Write-Host "找不到旧版 workspace：$oldWs"; exit 2 }
if ([IO.Path]::GetFullPath($oldWs).TrimEnd('\') -ieq [IO.Path]::GetFullPath($newWs).TrimEnd('\')) { Write-Host '选择的就是本版目录，无需迁移'; exit 2 }
# 只迁移数据：账号采集快照、发表回执、微信账号缓存、历史快照、隐藏账号设置、历史样本
$dirs = @('.data', 'publish-history', '历史样本数据', '视频号复盘\data')
$files = @('wechat-accounts.json', 'wechat-accounts.meta.json', '视频号复盘\hidden-accounts.json')
foreach ($d in $dirs) {
  $src = Join-Path $oldWs $d
  if (-not (Test-Path -LiteralPath $src)) { continue }
  $dst = Join-Path $newWs $d
  New-Item -ItemType Directory -Force -Path $dst | Out-Null
  # /E 含子目录；/XO 目标较新时不覆盖；不用 /MIR，避免删掉新版已有的数据
  & robocopy.exe $src $dst /E /XO /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { Write-Host "复制失败：$d（robocopy 退出码 $LASTEXITCODE）"; exit 3 }
  Write-Host "已迁移：$d"
}
foreach ($f in $files) {
  $src = Join-Path $oldWs $f
  if (Test-Path -LiteralPath $src) {
    $dst = Join-Path $newWs $f
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dst) | Out-Null
    Copy-Item -LiteralPath $src -Destination $dst -Force
    Write-Host "已迁移：$f"
  }
}
. (Join-Path $NewRoot 'portable-settings.ps1')
$node = Resolve-PortablePath $PortableSettings.Node
Push-Location -LiteralPath $newWs
try {
  & $node (Join-Path $newWs '视频号复盘\build-data.mjs')
  & $node (Join-Path $newWs '可视化看板\build-single.mjs')
} finally { Pop-Location }
Write-Host '迁移完成，看板已按迁移后的数据重建。'
