import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {waitChromePort} from './wait-chrome-port.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import path from 'node:path';

// 每一条模拟任务单独启动 Windows PowerShell，仅加载实际的窗口与身份检查函数。
const script = String.raw`
$ErrorActionPreference='Stop'
$ScriptRoot=$env:TEST_ROOT
$Node=$env:TEST_NODE
$LogFile=Join-Path $ScriptRoot 'session.log'
$Profile=5
$SwitchInSession=$AllPublish=$SkipCollect=$true
$KeepBrowser=$env:TEST_STEP -ne 'last'
$errors=$null
$tree=[Management.Automation.Language.Parser]::ParseFile((Join-Path $env:TEST_SOURCE 'auto-publish.ps1'),[ref]$null,[ref]$errors)
if ($errors) { throw $errors[0] }
foreach ($name in 'Invoke-Node','Invoke-LoginStep','Test-LocalPort','Connect-PublishBrowser','Test-ReusedAccount','Close-Browser','Switch-OrLogout') {
  $definition=$tree.Find({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $name},$true)
  . ([scriptblock]::Create($definition.Extent.Text))
}
function Write-Log($msg) { Write-Host $msg }
function Start-PermissionWatcher {}
function Stop-PermissionWatcher {}
function Write-WeChatCheck {}
function Stop-StaleBrowser { throw 'Do not terminate this process' }
if ($env:TEST_STEP -eq 'first') {
  $ProfileDir=$env:TEST_PROFILE
  $Port=[int]$env:TEST_PORT
  $BrowserStarted=$true
} else {
  if (-not (Connect-PublishBrowser)) {throw 'No reuse'}
  if ($Port -ne [int]$env:TEST_PORT) {throw 'Port changed'}
  if (Test-ReusedAccount 'other') {throw 'Wrong account accepted'}
  if (-not (Test-ReusedAccount 'test')) {throw 'Account did not match'}
}
Switch-OrLogout
Close-Browser
Close-Browser
`;

test('视频号三次独立任务复用同一个离线窗口，防止串号和覆盖未保存作品',async t=>{
  const source=path.resolve(import.meta.dirname,'..');
  mkdirSync(path.join(source,'.tmp'),{recursive:true});
  const root=mkdtempSync(path.join(source,'.tmp','wx-session-'));
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:5}));
  mkdirSync(path.join(root,'tools','sph'),{recursive:true});
  for (const f of ['wechat-session.mjs','login-step.mjs','auth-check.mjs','tools/sph/account-panel.mjs']) {
    copyFileSync(path.join(source,f),path.join(root,f));
  }
  const profile=path.join(root,'.browser','persist-sph-5');
  const ctx=await chromium.launchPersistentContext(profile,{
    channel:'chrome',headless:true,serviceWorkers:'block',
    args:['--remote-debugging-port=0','--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND']
  });
  t.after(()=>ctx.close().catch(()=>{}));
  const page=ctx.pages()[0];
  const url='https://channels.weixin.qq.com/platform';
  let checks=0,navigate=false;
  await ctx.route('**/*',async route=>{
    const address=route.request().url();
    if (address===url) return route.fulfill({contentType:'text/html',body:'<main>Offline</main>'});
    if (address==='https://channels.weixin.qq.com/cgi-bin/mmfinderassistant-bin/auth/auth_data') {
      checks++;
      if (navigate) {
        navigate=false;
        await page.reload({waitUntil:'domcontentloaded'});
        return route.abort().catch(()=>{});
      }
      return route.fulfill({json:{errCode:0,data:{finderUser:{nickname:'test'}}}});
    }
    return route.abort();
  });
  await page.goto(url);
  await page.evaluate(()=>window.unchanged=true);
  const port=await waitChromePort(path.join(profile,'DevToolsActivePort'));
  const run=step=>promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
    Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,timeout:22000,
    env:{...process.env,TEST_ROOT:root,TEST_NODE:process.execPath,TEST_PORT:port,TEST_PROFILE:profile,TEST_SOURCE:source,TEST_STEP:step}});
  await run('first');
  const marker=path.join(profile,'workbench-session');
  const signature=readFileSync(marker);
  writeFileSync(marker,'wrong');
  await assert.rejects(run('middle'));
  writeFileSync(marker,signature);
  await page.evaluate(()=>document.body.innerHTML='<textarea>draft</textarea>');
  await assert.rejects(run('middle'));
  assert.equal(await page.locator('textarea').inputValue(),'draft');
  await page.locator('textarea').evaluate(el=>el.remove());
  await page.evaluate(()=>{
    const root=document.createElement('div');
    root.className='post-create-wrap';
    root.innerHTML='<input type="file" accept="video/mp4"><div contenteditable="true"></div>';
    root.__vue__={$data:{postMedia:{fileSize:'12345'}}};
    document.body.appendChild(root);
  });
  await assert.rejects(run('middle'));
  assert.equal(await page.locator('.post-create-wrap').evaluate(el=>el.__vue__.$data.postMedia.fileSize),'12345');
  await page.locator('.post-create-wrap').evaluate(el=>el.remove());
  const extra=await ctx.newPage();
  await assert.rejects(run('middle'));
  await extra.close();
  assert.equal(checks,0);
  await run('middle');
  assert.equal(await page.evaluate(()=>window.unchanged),true);
  assert.equal(checks,2);
  // 授权回跳发生在检查身份期间，脚本应重新读取新页面而非重新登录。
  navigate=true;
  await promisify(execFile)(process.execPath,[path.join(root,'auth-check.mjs'),String(port),'test'],
    {windowsHide:true,timeout:8000});
  assert.equal(checks,4);
  const closed=ctx.waitForEvent('close',{timeout:18000});
  await Promise.all([run('last'),closed]);
  assert.equal(checks,6);
});
