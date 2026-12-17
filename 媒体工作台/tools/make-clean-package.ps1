# 制作不带任何账号数据的分发包（发给新电脑/同事前使用）
# 用法：powershell -File tools\make-clean-package.ps1 -Target D:\分发\媒体工作台
# 只复制程序和运行环境；workspace 里的采集数据、发表回执、账号缓存、日志、浏览器配置全部不带。
param([Parameter(Mandatory = $true)][string]$Target)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
if (Test-Path -LiteralPath $Target) { throw "目标目录已存在，请换一个新目录：$Target" }
New-Item -ItemType Directory -Force -Path $Target | Out-Null
$ws = Join-Path $Root 'workspace'
& robocopy.exe $Root $Target /E /NFL /NDL /NJH /NJS /NP `
  /XD (Join-Path $Root 'logs') (Join-Path $Root '.browser') (Join-Path $Root '.tmp') (Join-Path $Root 'runtime\cache') `
      (Join-Path $ws '.data') (Join-Path $ws 'publish-history') (Join-Path $ws '历史样本数据') (Join-Path $ws '视频号复盘\data') `
  /XF 'wechat-accounts.json' 'wechat-accounts.meta.json' 'data-summary.json' 'data.js' '媒体工作台-单文件版.html' 'hidden-accounts.json' | Out-Null
if ($LASTEXITCODE -ge 8) { throw "复制失败（robocopy 退出码 $LASTEXITCODE）" }
$tws = Join-Path $Target 'workspace'
foreach ($d in '.data\sph', 'publish-history') { New-Item -ItemType Directory -Force -Path (Join-Path $tws $d) | Out-Null }
'{ "ids": [], "names": [] }' | Set-Content -LiteralPath (Join-Path $tws '视频号复盘\hidden-accounts.json') -Encoding UTF8
. (Join-Path $Root 'portable-settings.ps1')
$node = Resolve-PortablePath $PortableSettings.Node
& $node (Join-Path $tws '视频号复盘\build-data.mjs')
& $node (Join-Path $tws '可视化看板\build-single.mjs')
Write-Host "已生成干净分发包：$Target（不含任何账号数据）"
