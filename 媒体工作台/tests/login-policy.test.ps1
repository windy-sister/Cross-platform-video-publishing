# 登录分阶段判定单测：直接从 auto-publish.ps1 抽出 Get-LoginDecision，离线验证四条分支。
# 不启动浏览器、不登录微信，可随时重复运行。
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$engine = Join-Path (Split-Path $here -Parent) 'auto-publish.ps1'
if (-not (Test-Path -LiteralPath $engine)) { Write-Host "找不到引擎脚本：$engine"; exit 1 }

$tokens = $null
$errors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($engine, [ref]$tokens, [ref]$errors)
if ($errors.Count -gt 0) { Write-Host "引擎脚本语法错误，无法取函数：$($errors[0].Message)"; exit 1 }
$fns = $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq 'Get-LoginDecision' }, $true)
if ($fns.Count -ne 1) { Write-Host "应恰好有 1 个 Get-LoginDecision，实际 $($fns.Count)"; exit 1 }
. ([ScriptBlock]::Create($fns[0].Extent.Text))

$fail = 0
function Check([string]$name, [double]$elapsed, [bool]$requested, [bool]$authorized, [double]$authorizedFor, [bool]$grace, [string]$expect) {
  $got = Get-LoginDecision $elapsed $requested $authorized $authorizedFor $grace
  if ($got -eq $expect) {
    Write-Host ("PASS  {0} -> {1}" -f $name, $got)
  } else {
    Write-Host ("FAIL  {0} -> {1}（应为 {2}）" -f $name, $got, $expect)
    $script:fail++
  }
}

# 正常路径：还没到任何阈值，继续等
Check '健康 5s 已请求未授权'        5  $true  $false 0     $false 'continue'
Check '健康 11s 已请求未授权'       11 $true  $false 0     $false 'continue'
# 第一条：没有快捷登录入口，15 秒即判失败（不看次数）
Check '无入口 14.9s'               14.9 $false $false 0    $false 'continue'
Check '无入口 15s'                 15  $false $false 0     $false 'fail-no-entry'
Check '无入口 40s'                 40  $false $false 0     $false 'fail-no-entry'
# 第二条：授权窗认不出，12 秒提示并延长，且只延长一次
Check '授权窗 11.9s 首次'          11.9 $true $false 0     $false 'continue'
Check '授权窗 12s 首次'            12  $true  $false 0     $false 'grace'
Check '授权窗 12s 已延长过'        12  $true  $false 0     $true  'continue'
Check '授权窗 30s 已延长过'        30  $true  $false 0     $true  'continue'
# 已授权但平台不回身份：授权后 20 秒判失败
Check '已授权 19s'                 30  $true  $true  19    $false 'continue'
Check '已授权 20s'                 31  $true  $true  20    $false 'fail-slow-identity'
# 已授权后不看「无入口」与「授权窗」两条
Check '已授权 25s 但 elapsed 大'    60  $true  $true  25    $true  'fail-slow-identity'
# 已选中账号、等待平台确认（requested=true authorized=false）仍受授权窗阈值约束
Check '已选号 15s 未授权'           15  $true  $false 0     $false 'grace'

if ($fail -eq 0) { Write-Host 'ALL PASSED'; exit 0 } else { Write-Host "FAILED: $fail"; exit 1 }
