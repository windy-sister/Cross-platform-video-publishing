# Isolated state machine test. Only import login functions, never the batch entry point.
$ErrorActionPreference = 'Stop'
$file = Join-Path (Split-Path $PSScriptRoot -Parent) 'auto-publish.ps1'
$errors = $null
$tree = [Management.Automation.Language.Parser]::ParseFile($file,[ref]$null,[ref]$errors)
if ($errors) { throw $errors[0] }
foreach ($name in 'Invoke-LoginAttempts','Login-Account','Login-AccountWithRetry','Get-LoginDecision') {
  $definition = $tree.Find({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $name},$true)
  . ([scriptblock]::Create($definition.Extent.Text))
}
$ScriptRoot = $ToolsRoot = $PSScriptRoot
$Port = 0
$script:MaxLoginTriggers = 3
function Clear-WeChatAuthDialogs { return 0 }
function Restore-WeChatMainWindow {}
function Start-Browser { throw 'Must not restart into the same account' }
function Write-Log($message) { $script:messages += $message }
function Start-Sleep {
  if ($case -eq 'timeout') { $script:LoginDeadline=[datetime]::UtcNow.AddSeconds(-1) }
}
function Invoke-LoginStep($seconds,$exe,$params) {
  if ($params[0] -like '*auth-check.mjs') {
    $script:reads++
    if ($case -eq 'batch' -and $reads -gt 1) { return 0 }
    if ($case -eq 'quick' -and $reads -gt 1) {
      if ($reads -le 4) { return 3 }
      return 0
    }
    if ($case -eq 'correct' -or ($case -in 'auto','picker' -and $reads -gt 2) -or
        ($case -eq 'manual' -and $reads -gt 3)) { return 0 }
    if ($case -eq 'auto' -and $reads -eq 2) { return 3 }
    if ($reads -gt 4) { throw 'Unexpected identity loop' }
    return 4
  }
  if ($params[2] -eq '--logout-mismatch' -and $params[3] -eq 'target') {
    $script:logouts++
    if ($case -eq 'picker') { return 11 }
    if ($case -eq 'logout-failed') { return 3 }
    return 0
  }
  if ($params[2] -eq '--panel') {
    if ($case -eq 'quick' -and $reads -lt 4) { return 1 }
    return 0
  }
  if ($case -eq 'quick' -and $params[0] -like '*trigger-quick-port.mjs') {
    if ($logouts -ne 1 -or $reads -ne 2) { throw 'Unexpected quick login' }
    return 0
  }
  if ($case -eq 'quick' -and $params[-1] -like '*confirm-wechat.ps1' -and $reads -eq 3) { return 0 }
  if ($params[0] -like '*select-account.mjs' -and $params[2] -eq 'target') {
    if ($case -eq 'batch') { $script:selections++; return 0 }
    if ($script:logouts -ne 1) { throw 'Selection before verified logout' }
    $script:selections++
    if ($case -in 'auto','quick','picker') { return 0 }
    return 5
  }
  throw "Unexpected step $params"
}
foreach ($case in 'correct','auto','quick','picker','manual','timeout','logout-failed') {
  $script:TotalLoginTriggers=0
  $script:reads = $script:selections = $script:logouts = 0
  $script:messages = @()
  $verified = Login-AccountWithRetry 'target'
  if ($verified -ne ($case -notin 'timeout','logout-failed')) { throw "Invalid verification result $case" }
  if ($selections -ne [int]($case -notin 'correct','logout-failed')) { throw "Invalid selection count $case" }
  if ($logouts -ne [int]($case -ne 'correct')) { throw "Invalid logout count $case" }
  if ($case -eq 'manual' -and $reads -ne 4) { throw 'Missing final identity check' }
  if ($case -eq 'quick' -and ($reads -ne 5 -or $script:TotalLoginTriggers -ne 1)) { throw 'Quick login not verified' }
  Write-Host "PASS $case"
}
foreach ($reuse in $false,$true) {
  $case='batch'
  $script:ReusedBrowser=$reuse
  $KeepBrowser=-not $reuse
  $SwitchInSession=$AllPublish=$SkipCollect=$true
  $script:reads=$script:selections=$script:logouts=0
  if (-not (Login-AccountWithRetry 'target') -or $reads -ne 2 -or $selections -ne 1 -or $logouts) {
    throw "In-session switch failed: reuse=$reuse"
  }
  Write-Host "PASS batch switch without logout, reuse=$reuse"
}

# Replay batch transitions with no real browser or WeChat calls. Each step must
# occur in order, including a fresh identity read before and after recovery.
function Start-Sleep {
  if ($selected) { Set-Variable -Scope 1 -Name verifyUntil -Value ([datetime]::UtcNow.AddSeconds(-1)) }
}
function Invoke-LoginStep($seconds,$exe,$params) {
  $step = switch -Wildcard ($params[0]) {
    '*auth-check.mjs' { 'auth' }
    '*trigger-quick-port.mjs' { 'quick' }
    '*select-account.mjs' { $params[2] }
    default { if ($params[-1] -like '*confirm-wechat.ps1') { 'confirm' } else { throw "Unexpected $params" } }
  }
  if ($step -eq '--logout-mismatch' -and $params[3] -ne 'target') { throw 'Missing target' }
  $expected,$result = $script:steps.Dequeue().Split('=')
  if ($step -ne $expected) { throw "$case expected $expected, got $step" }
  return [int]$result
}
function Test-BatchTransition($case,[bool]$success,[string]$sequence) {
  $script:steps=[Collections.Queue]::new([string[]]$sequence.Split(' '))
  $script:TotalLoginTriggers=0
  $script:messages=@()
  $verified=Login-AccountWithRetry 'target'
  if ($verified -ne $success -or $steps.Count) { throw "$case incorrect result, remaining steps: $steps" }
  Write-Host "PASS $case reuse=$ReusedBrowser keep=$KeepBrowser"
}
foreach ($mode in 'fresh','reuse','last') {
  $script:ReusedBrowser=$mode -eq 'reuse'
  $KeepBrowser=$mode -eq 'fresh'
  Test-BatchTransition 'same' $true 'auth=0'
  Test-BatchTransition 'delayed match' $true 'auth=4 target=5 auth=0'
  $missing='auth=4 target=5 auth=4 --logout-mismatch'
  Test-BatchTransition 'recover' $true "$missing=0 auth=3 --panel=1 quick=0 auth=3 --panel=1 confirm=0 auth=3 --panel=0 target=0 auth=0"
  Test-BatchTransition 'picker' $true "$missing=11 auth=4 target=0 auth=0"
  Test-BatchTransition 'already matched' $true "$missing=10 auth=0"
  Test-BatchTransition 'still missing' $false "$missing=0 auth=4 target=5"
  Test-BatchTransition 'click had no effect' $true 'auth=4 target=0 auth=4 auth=4 --logout-mismatch=0 auth=3 --panel=0 target=0 auth=0'
  Test-BatchTransition 'wrong after recovery' $false "$missing=0 auth=4 target=0 auth=4 auth=4"
  Test-BatchTransition 'logout blocked' $false "$missing=3"
  foreach ($code in 3,4,6,124) {
    Test-BatchTransition "no logout on selector code $code" $false "auth=4 target=$code"
  }
}
