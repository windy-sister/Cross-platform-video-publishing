import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createVideoUpload,uploadPhase,waitForUpload} from '../wechat-upload.mjs';

const empty = {form:true,size:0,canPost:false,percent:null};
const ready = {...empty,size:123,canEdit:true,tip:'请填写描述'};

test('微信视频就绪与可发表是两个阶段，预览和进度条不能单独证明上传成功', () => {
  assert.equal(uploadPhase(ready,123),'可编辑');
  assert.equal(uploadPhase({...empty,preview:true,percent:100},123),'等待微信确认视频');
  assert.equal(uploadPhase({...empty,canPost:true},123),'等待上传启动');
  assert.equal(uploadPhase({...ready,canPost:true,busy:true},123),'正在上传或处理');
  assert.equal(uploadPhase({...ready,canPost:true,percent:0},123),'正在上传或处理');
  assert.equal(uploadPhase({...ready,canEdit:false,canPost:true},123),'可编辑');
  assert.equal(uploadPhase({...ready,size:0,remote:true},123),'可编辑');
  assert.throws(()=>uploadPhase({...ready,size:432},123),/大小不一致/);
  assert.throws(()=>uploadPhase({...ready,error:'视频转码失败'},123),/视频转码失败/);
  assert.throws(()=>uploadPhase({...ready,form:false},123),/表单已离开/);
});

test('无信号提前退出，真实进度继续等待，防止短暂就绪误判', async () => {
  let clock=0;
  const options={now:()=>clock,sleep:async ms=>{clock+=ms;}};
  await assert.rejects(waitForUpload(async()=>empty,123,()=>{},options),/30 秒未显示上传信号/);
  assert.ok(clock>=30000 && clock<32000);
  let reads=0;
  const read=async()=>{
    reads++;
    return reads===1 || reads>45 ? ready : {...empty,percent:reads};
  };
  assert.equal(await waitForUpload(read,123,()=>{},options),ready);
  assert.equal(reads,47);
  await assert.rejects(waitForUpload(async()=>({...empty,percent:50}),123,()=>{},options),/正在上传或处理超时/);
});

test('后台等待不计入无信号时限，恢复后核对原视频，超时或丢失进度不重复选片',async()=>{
  let now=0, restores=0;
  const options={now:()=>now,sleep:async ms=>{now+=ms;},restore:async()=>{restores++;},noSignalMs:1500};
  const read=async()=>now<3000 ? {...empty,hidden:true} : now<4200 ? empty : ready;
  assert.equal(await waitForUpload(read,123,()=>{},options),ready);
  assert.equal(restores,1);
  await assert.rejects(waitForUpload(async()=>({...empty,hidden:true}),123,()=>{},options),
    e=>/仍在后台/.test(e.message) && !e.retrySelection);
  let first=true;
  await assert.rejects(waitForUpload(async()=>{
    if (first) { first=false; return {...empty,percent:3}; }
    return empty;
  },123,()=>{},options),e=>/未显示上传信号/.test(e.message) && e.retrySelection===false);
});

test('断网 Chrome 只选视频，识别控件重建、微信错误、封面和最终提交条件', async t=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const context=await browser.newContext({offline:true,serviceWorkers:'block'});
  const page=await context.newPage();
  const dir=mkdtempSync(path.join(tmpdir(),'wx-upload-'));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  const file=path.join(dir,'测试，选中成片.mp4');
  writeFileSync(file,Buffer.alloc(123));
  const c=await context.newCDPSession(page);
  let id;
  c.on('Runtime.executionContextCreated',({context})=>{if(context.auxData.isDefault)id=context.id;});
  await c.send('Runtime.enable');
  await c.send('DOM.enable');
  const setup=async mode=>{
    await page.setContent('<div class="post-create-wrap"><input type=file accept="image/*" id=other>'+
      '<div class="upload"><div class="post-upload-wrap"><input type=file accept="video/mp4,video/*"></div></div>'+
      '<div class="vertical-img-wrap"><button hidden class="edit-btn">编辑</button></div><button id=submit disabled>发表</button></div>');
    await page.evaluate(mode=>{
      const root=document.querySelector('.post-create-wrap');
      const data={postValidState:{canPost:false,disablePostTip:'请填写描述'}};
      root.__vue__={$data:data};
      const input=root.querySelector('.upload input');
      if(mode==='multiple') input.after(input.cloneNode());
      input.onchange=()=>{
        data.postMedia={fileSize:input.files[0].size};
        input.remove();
        if(mode==='error') data.postValidState.videoInVaildTip='视频编码不符合要求';
        if(mode==='alert') root.insertAdjacentHTML('beforeend','<div role="alert">上传失败，请稍后重试</div>');
        root.querySelector('.edit-btn').hidden=false;
      };
    },mode);
    return createVideoUpload(c.send.bind(c),id,file,123,()=>{},()=>{});
  };
  const ok=await setup('ok');
  await ok.upload();
  assert.equal(await page.locator('#other').evaluate(el=>el.files.length),0);
  await assert.rejects(ok.verify('publish'),/请填写描述/);
  await page.evaluate(()=>{
    document.querySelector('.post-create-wrap').__vue__.$data.postValidState={canPost:true,disablePostTip:''};
  });
  await assert.rejects(ok.verify('publish'),/不可发表/);
  await page.locator('#submit').evaluate(el=>el.disabled=false);
  await ok.verify('publish');
  await page.evaluate(()=>{document.querySelector('.post-create-wrap').__vue__.$data.postMedia.fileSize=99;});
  await assert.rejects(ok.verify('publish'),/大小不一致/);
  await assert.rejects((await setup('multiple')).upload(),/控件数量异常/);
  await assert.rejects((await setup('error')).upload(),/视频编码不符合要求/);
  await assert.rejects((await setup('alert')).upload(),/上传失败，请稍后重试/);

  // 首次选片未触发上传信号且页面仍空白时，应自动清空控件并重试选片成功
  await page.setContent('<div class="post-create-wrap"><div class="upload"><div class="post-upload-wrap"><input type=file accept="video/mp4,video/*"></div></div><div class="vertical-img-wrap"><button hidden class="edit-btn">编辑</button></div><button id=submit disabled>发表</button></div>');
  await page.evaluate(()=>{
    const root=document.querySelector('.post-create-wrap');
    const data={postValidState:{canPost:false,disablePostTip:'请填写描述'}};
    root.__vue__={$data:data};
    let tries=0;
    const input=root.querySelector('.upload input');
    input.addEventListener('change',()=>{
      tries++;
      if (tries===1) return; // 模拟第一次微信未响应该 change 事件
      data.postMedia={fileSize:input.files[0].size};
      root.querySelector('.edit-btn').hidden=false;
    });
  });
  const logs=[];
  const retryUpload=createVideoUpload(c.send.bind(c),id,file,123,()=>{},m=>logs.push(m));
  await retryUpload.upload({firstNoSignalMs:80,sleep:ms=>new Promise(r=>setTimeout(r,Math.min(ms,20)))});
  assert.ok(logs.some(m=>m.includes('重试选片')));

  // 微信已取走文件但还没返回媒体信息时，只等首次上传，不重新派发 change。
  await setup('ok');
  await page.evaluate(()=>{
    const root=document.querySelector('.post-create-wrap');
    const input=root.querySelector('.upload input');
    window.selections=0;
    input.onchange=()=>{
      window.selections++;
      input.value='';
    };
  });
  const consumed=createVideoUpload(c.send.bind(c),id,file,123,()=>{},msg=>logs.push(msg));
  await consumed.upload({firstNoSignalMs:25,sleep:async ms=>{
    if (logs.some(m=>m.includes('微信已取走'))) await page.evaluate(()=>{
      const root=document.querySelector('.post-create-wrap');
      root.__vue__.$data.postMedia={fileSize:'123'};
      root.querySelector('.edit-btn').hidden=false;
    });
    await new Promise(r=>setTimeout(r,Math.min(ms,10)));
  }});
  assert.equal(await page.evaluate(()=>window.selections),1);

  // 模拟复用的窗口被最小化，微信只在恢复可见后才处理文件。
  await setup('ok');
  await page.evaluate(()=>{
    Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>window.front?'visible':'hidden'});
  });
  const events=[];
  const send=async(method,params)=>{
    if (method==='Browser.getWindowForTarget') return {windowId:1,bounds:{windowState:'minimized'}};
    if (method==='Browser.setWindowBounds') {
      assert.equal(params.bounds.windowState,'normal');
      events.push('restore');
      return {};
    }
    if (method==='Page.bringToFront') {
      events.push('front');
      await page.evaluate(()=>window.front=true);
    }
    if (method==='DOM.setFileInputFiles') events.push('pick');
    return c.send(method,params);
  };
  await createVideoUpload(send,id,file,123,()=>{},()=>{}).upload();
  assert.deepEqual(events,['restore','front','pick']);
  await setup('ok');
  await page.evaluate(()=>{window.front=false;});
  const blocked=createVideoUpload(async(method,params)=>{
    if (method==='Page.bringToFront') return {};
    return send(method,params);
  },id,file,123,()=>{},()=>{});
  await assert.rejects(blocked.upload({sleep:async()=>{}}),/仍在后台/);
  assert.equal(events.filter(s=>s==='pick').length,1);
});
