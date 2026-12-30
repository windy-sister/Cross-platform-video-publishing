import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {createHash} from 'node:crypto';
import {execFile,spawnSync} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {MANAGE_URL,UPLOAD_URL} from '../../.panel/douyin_publish.mjs';
import {prepareLocationPrivacy} from '../../.panel/douyin_privacy.mjs';

// 隔离的 Chrome、临时目录及合成色块。所有 HTTP 请求均在本机拦截，禁用代理与外网 DNS。
for (const scenario of ['正常','查重时关闭','提交后关闭','连续关闭']) {
test('抖音 CLI 离线发布和回执核对 · '+scenario,async t=>{
  const dir=mkdtempSync(path.join(tmpdir(),'dy-flow-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:5}));
  const ff=spawnSync('py',['-3','-c','import imageio_ffmpeg as ff;print(ff.get_ffmpeg_exe())'],{encoding:'utf8',windowsHide:true});
  if (ff.status!==0) return t.skip('生成测试色块需要 imageio_ffmpeg');
  const videoPath=path.join(dir,'sample.mp4');
  const make=spawnSync(ff.stdout.trim(),['-loglevel','error','-f','lavfi','-i','color=c=blue:s=120x160:d=1','-c:v','mpeg4',videoPath],{windowsHide:true});
  assert.equal(make.status,0,make.stderr?.toString());
  const profileDir=path.join(dir,'test');
  prepareLocationPrivacy(profileDir);
  const ctx=await chromium.launchPersistentContext(profileDir,{
    channel:'chrome',headless:true,serviceWorkers:'block',
    args:['--remote-debugging-port=0','--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND']
  });
  const page=ctx.pages()[0];
  page.on('pageerror',err=>t.diagnostic(err.message));
  page.on('requestfailed',req=>t.diagnostic(req.url().slice(0,90)+' '+req.failure()?.errorText));
  const title='本地测试作品标题仅用于验证';
  let submitted=0;
  const header='<meta charset=utf-8><header><span class="avatar-name">测试账号</span>数据中心 内容管理 创作服务</header>';
  const form=header+'<input id="video" type=file accept="video/*" onchange="document.querySelector(\'main\').hidden=false">'+
    '<main hidden><div>视频上传成功</div><div>重新上传</div><input placeholder="填写作品标题"><div contenteditable=true></div>'+
    '<div class="coverControl-x">竖封面 3:4<div class="cover-x"><img id="outer"><span onclick="document.querySelector(\'dialog\').showModal()">选择封面</span></div></div>'+
    '<dialog><div class="steps-x"><div class="step-x step-active-x">设置竖封面</div></div>'+
    '<div class="semi-upload">上传封面<input type=file accept="image/*" onchange="document.getElementById(\'inner\').src=window.URL.createObjectURL(this.files[0])"></div>'+
    '<img id="inner"><button onclick="document.getElementById(\'outer\').src=document.getElementById(\'inner\').src;this.closest(\'dialog\').close()">完成</button></dialog>'+
    '<section>自主声明<button id="decl" onclick="document.getElementById(\'option\').hidden=false">请选择自主声明</button></section>'+
    '<div role="listbox" id="option" hidden><button onclick="document.getElementById(\'decl\').innerText=this.innerText;this.parentNode.hidden=true">内容由AI生成</button></div>'+
    '<button onclick="this.nextSibling.hidden=false">定时发布</button><input hidden placeholder="日期和时间">'+
    '<button onclick="window.localSubmit()">发布</button></main>';
  let closures=0, uploads=0;
  if (scenario!=='正常') await ctx.newPage(); // 保留空白页，允许同一个离线浏览器重建管理页。
  await ctx.exposeBinding('localSubmit',async ({page:active})=>{
    submitted++;
    if (scenario==='提交后关闭') {closures++;await active.close();}
  });
  await ctx.exposeBinding('localSearch',async ({page:active})=>{
    if (scenario==='连续关闭' || (scenario==='查重时关闭' && !closures)) {
      closures++;
      await active.close();
    }
  });
  await ctx.route('**/*',route=>{
    const url=route.request().url();
    if (url===MANAGE_URL) return route.fulfill({contentType:'text/html',body:header+
      '<main><input placeholder="搜索作品标题、正文" onkeydown="if(event.key===\'Enter\'){window.localSearch();this.nextSibling.hidden=false}"><div class="manage-v2-list-fixture" hidden>'+
      (submitted ? [title+' 完整正文'] : ['相关甲','相关乙','相关丙','相关丁','相关戊'])
        .map(text=>'<article><button class="creator-work-card__title-fixture">'+text+'</button></article>').join('')+
      '<div class="load-more-fixture"><div class="loading-text-fixture">没有更多作品</div></div></div></main>'});
    if (url===UPLOAD_URL) {uploads++;return route.fulfill({contentType:'text/html',body:form});}
    if (url.startsWith('blob:')) return route.continue();
    return route.abort();
  });
  try {
    await page.goto(MANAGE_URL);
    const bytes=Buffer.from(await page.evaluate(()=>{
      const canvas=document.createElement('canvas');
      canvas.width=120;canvas.height=160;
      canvas.getContext('2d').fillRect(0,0,120,160);
      return canvas.toDataURL().split(',')[1];
    }),'base64');
    const cover34Path=path.join(dir,'cover.png');
    writeFileSync(cover34Path,bytes);
    const job=path.join(dir,'test.json');
    const schedule=new Date(Date.now()+32*3600000).toISOString().slice(0,16).replace('T',' ');
    writeFileSync(job,JSON.stringify({
      accountKey:'test',expectedLabel:'抖音 测试账号',chromeExe:path.join(dir,'no-browser.exe'),profileDir,
      videoPath,title,desc:'完整正文',tags:['汽车','测试'],schedule,aiDeclaration:true,submissionGuard:path.join(dir,'attempt.json'),
      cover34Path,coverHashes:{34:createHash('sha256').update(bytes).digest('hex')}
    }));
    const run=promisify(execFile)(process.execPath,[path.resolve(import.meta.dirname,'../../.panel/douyin_chrome.mjs'),'publish',job],{timeout:80000});
    if (scenario==='连续关闭') {
      await assert.rejects(run,e=>e.code===1 && e.stdout.match(/正在恢复窗口/g)?.length===1);
      assert.equal(closures,2);
      assert.equal(uploads,0);
      assert.equal(submitted,0);
      return;
    }
    const {stdout}=await run.catch(e=>{throw new Error(e.stdout+'\n'+e.stderr);});
    if (scenario!=='正常') {
      assert.equal(closures,1);
      assert.equal(stdout.match(/正在恢复窗口/g)?.length,1);
      if (scenario==='提交后关闭') assert.match(stdout,/仅核验回执/);
    }
    assert.equal(uploads,1);
    assert.equal(submitted,1);
    assert.match(stdout,/已比对 5 条，命中 0 条/);
    assert.match(stdout,/作品标题和简介正文已回读核对[\s\S]*正在导入 3:4[\s\S]*标题、简介与话题已回读核对/);
    const receipt=JSON.parse(stdout.match(/RESULT_JSON: (.+)/)[1]);
    assert.equal(receipt.ok,true);
    assert.equal(receipt.schedule,schedule);
    assert.equal(receipt.verifiedCount,1);
  } finally {
    await ctx.close();
  }
});
}
