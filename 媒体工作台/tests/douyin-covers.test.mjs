import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {createHash} from 'node:crypto';
import {mkdtempSync, rmSync, writeFileSync, copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {applyCovers, readCovers, waitForVideoUpload} from '../../.panel/douyin_covers.mjs';
import {checkCovers} from '../check-covers.mjs';

test('抖音双封面验证，不访问抖音或提交作品', async t => {
  const browser = await chromium.launch({channel:'chrome', headless:true});
  t.after(() => browser.close());
  const page = await browser.newPage();
  const dir = mkdtempSync(path.join(tmpdir(),'dy-covers-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const job = {coverHashes:{}};
  for (const key of ['34','43']) {
    const data = await page.evaluate(key => {
      const canvas = document.createElement('canvas');
      canvas.width = Number(key[0])*50;
      canvas.height = Number(key[1])*50;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = key === '34' ? 'red' : 'blue';
      ctx.fillRect(0,0,canvas.width,canvas.height);
      return canvas.toDataURL().split(',')[1];
    }, key);
    const file = path.join(dir,key+'.png');
    const bytes = Buffer.from(data, 'base64');
    writeFileSync(file,bytes);
    job['cover'+key+'Path'] = file;
    job.coverHashes[key] = createHash('sha256').update(bytes).digest('hex');
  }
  const files = readCovers(job);
  const v = path.join(dir,'封面_3比4.png');
  const h = path.join(dir,'封面_4比3.png');
  copyFileSync(job.cover34Path, v);
  assert.deepEqual(checkCovers(dir), {cover34:v});
  const vertical = readCovers({cover34Path:job.cover34Path,cover43Path:null,coverHashes:{34:job.coverHashes[34]}});
  assert.deepEqual(vertical.map(slot=>slot.key), ['34']);
  assert.throws(() => readCovers({...job,cover34Path:null}), /3:4/);
  copyFileSync(job.cover34Path, h);
  assert.throws(() => checkCovers(dir),/需要 4:3/);
  copyFileSync(job.cover43Path, h);
  assert.deepEqual(checkCovers(dir),{cover34:v, cover43:h});
  assert.throws(() => readCovers({...job,cover43Path:null}), /4:3/);
  assert.throws(() => readCovers({...job,cover43Path:job.cover34Path}), /变化/);
  async function setup(failure = '') {
    await page.setContent(`
      <style>img{width:120px;height:120px} .semi-upload {width:150px; height:70px}</style>
      <input type=file accept=image/* id=unrelated>
      <div class=title-content-abc>设置封面</div>
      <div class=coverControl-abc>竖封面<span>3:4</span>
        <div class=cover-abc><div class=background-abc><img aria-hidden=true id=outer></div><span onclick="document.querySelector('dialog').showModal()">选择封面</span></div>
      </div>
      <div class=coverControl-abc>横封面<span>4:3</span>
        <div class=cover-abc><div class=background-abc><img aria-hidden=true id=horizontal></div><span>选择封面</span></div>
      </div>
      <dialog class="dy-creator-content-modal">
        <div class=steps-abc>
          <div class="step-abc step-active-xyz"><span>设置竖封面</span></div>
          <div class="step-abc"><span>设置横封面</span></div>
        </div>
        <div class=semi-upload>AI参考图<input id=reference type=file accept=image/*></div>
        <div class=semi-upload style="display:none"><div class=semi-upload-drag-area-main-text>上传封面</div><input type=file accept=image/*></div>
        <div class=semi-upload id=slot><div class=semi-upload-drag-area-main-text>上传封面</div>
          <input hidden id=upload type=file accept=".jpg,.png" class="semi-upload-hidden-input">
          <input hidden type=file class="semi-upload-hidden-input-replace">
        </div>
        <img id=editor>
        <button id=next>设置横封面</button><button id=done>完成</button>
      </dialog>
      <script>
        window.used = [];
        window.currentSlot = '34';
        window.images = {};
        document.querySelector('#next').onclick = () => {
          if (window.mode === 'step') return;
          setTimeout(() => {
            window.currentSlot = '43';
            document.querySelectorAll('.step-abc').forEach(el => el.classList.toggle('step-active-xyz'));
            document.querySelector('#next').hidden = true;
          },80);
        };
        window.mode = '${failure}';
        document.querySelector('#upload').onchange = e => {
          const file = e.target.files[0];
          window.used.push([window.currentSlot,file.name]);
          if (window.currentSlot === '43' && window.mode === 'skip') return;
          document.querySelector('#done').disabled = true;
          setTimeout(() => {
            document.querySelector('#editor').src = window.images[window.currentSlot] = URL.createObjectURL(file);
            document.querySelector('#done').disabled = false;
          }, 70);
        };
        document.querySelector('#done').onclick = () => {
          if (window.mode === 'stuck') return;
          document.querySelector('#outer').src = window.images['34'];
          if (window.mode !== 'unchanged') document.querySelector('#horizontal').src = window.images['43'];
          if (window.mode === 'wrong') document.querySelector('#horizontal').src = window.images['34'];
          document.querySelector('dialog').close();
        };
      </script>`);
  }
  await setup();
  await page.locator('.coverControl-abc').last().evaluate(el=>el.remove());
  await page.locator('#next').evaluate(el=>el.remove());
  await page.locator('#done').evaluate(el=>el.onclick = () => {
    document.querySelector('#outer').src = window.images['34'];
    document.querySelector('dialog').close();
  });
  const verifyVertical = await applyCovers(page,vertical,()=>{},2500);
  await verifyVertical();
  assert.deepEqual(await page.evaluate(()=>window.used),[['34','34.png']]);
  // 复现填写话题后，浮层持续拦截封面卡片的鼠标事件。
  await setup();
  await page.evaluate(()=>{
    const ed=document.createElement('div');
    ed.contentEditable='true';
    ed.textContent='测试简介 #汽车知识';
    const overlay=document.createElement('div');
    overlay.className='publish-mention-wrapper-LWv5ed';
    overlay.style='position:fixed;inset:0;z-index:99;background:white';
    overlay.textContent='话题联想';
    overlay.onclick=()=>window.clickedSuggestion=true;
    document.body.append(ed,overlay);
    ed.onkeydown=e=>{ if(e.key==='Escape') overlay.remove(); };
    ed.focus();
    document.querySelector('#done').onclick=()=>{
      if(window.currentSlot==='34') return document.querySelector('#next').click();
      document.querySelector('#outer').src=window.images['34'];
      document.querySelector('dialog').close();
    };
  });
  const checkSteps=await applyCovers(page,vertical,()=>{},2500);
  await checkSteps();
  assert.equal(await page.evaluate(()=>Boolean(window.clickedSuggestion)),false);
  assert.equal(await page.locator('[contenteditable]').innerText(),'测试简介 #汽车知识');
  assert.deepEqual(await page.evaluate(()=>window.used),[['34','34.png']]);
  await setup();
  await page.evaluate(()=>{
    document.querySelector('#done').onclick=()=>{
      const prompt=document.createElement('dialog');
      prompt.innerHTML='<p>未设置横封面</p><button>仅使用竖封面</button><button>设置横封面</button>';
      document.body.append(prompt);
      prompt.querySelector('button').onclick=()=>{
        document.querySelector('#outer').src=window.images['34'];
        prompt.close();
        document.querySelector('dialog').close();
      };
      prompt.showModal();
    };
  });
  const checkPrompt=await applyCovers(page,vertical,()=>{},2400);
  await checkPrompt();
  assert.deepEqual(await page.evaluate(()=>window.used),[['34','34.png']]);
  // 切换横图后旧竖图输入区仍然可见，最终卡片以背景图方式展示。
  await setup();
  await page.evaluate(()=>{
    const box=document.querySelector('#slot');
    box.dataset.ratio='3:4';
    const horizontal=box.cloneNode(true);
    horizontal.id='slot43';
    horizontal.dataset.ratio='4:3';
    const input=horizontal.querySelector('#upload');
    input.id='upload43';
    input.onchange=document.querySelector('#upload').onchange;
    box.after(horizontal);
    document.querySelector('#done').onclick=()=>{
      document.querySelector('#outer').src=window.images['34'];
      const el=document.querySelector('#horizontal').closest('.cover-abc');
      el.style.cssText='width:120px;height:90px;background-image:url('+window.images['43']+')';
      document.querySelector('dialog').close();
    };
  });
  const checkRatio=await applyCovers(page,files,()=>{},2500);
  await checkRatio();
  assert.deepEqual(await page.locator('#upload,#upload43').evaluateAll(els=>els.map(el=>el.files[0].name)),['34.png','43.png']);
  await setup();
  const verify = await applyCovers(page,files,()=>{},2500);
  assert.deepEqual(await page.evaluate(()=>window.used),[['34','34.png'],['43','43.png']]);
  assert.deepEqual(await page.locator('#unrelated,#reference').evaluateAll(inputs=>inputs.map(el=>el.files.length)),[0,0]);
  await verify();
  // 模拟抖音将临时 blob: 预览升级为正式 CDN URL（仍保持 3:4 比例）
  await page.route('https://cdn.example.test/cover34.png*', r => r.fulfill({contentType:'image/png', body:files[0].file.buffer}));
  await page.locator('#outer').evaluate(img => { img.src = 'https://cdn.example.test/cover34.png?sig=1'; });
  await verify();
  await page.locator('#outer').evaluate(img=>img.parentElement.setAttribute('aria-hidden','true'));
  await assert.rejects(verify,/预览发生变化/);
  await page.locator('#outer').evaluate(img=>img.parentElement.removeAttribute('aria-hidden'));
  await page.locator('#outer').evaluate(img=>img.removeAttribute('src'));
  await assert.rejects(verify,/预览发生变化/);
  for (const [mode,expected] of [
    ['skip', /4:3 横封面 导入失败/],
    ['unchanged', /4:3 横封面 发布页未确认/],
    ['wrong', /4:3 横封面 发布页未确认/],
    ['step', /未切换至 4:3 横封面/],
    ['stuck', /弹窗没有关闭/],
  ]) {
    await setup(mode);
    await assert.rejects(applyCovers(page,files,()=>{},1300),expected);
  }
  await setup();
  await page.locator('#slot').evaluate(el=>el.remove());
  await assert.rejects(applyCovers(page,files,()=>{},600), /找不到独立/);
});

test('等待视频就绪时隔离智能推荐封面进度，拒绝未完成或失败的上传', async t => {
  const browser = await chromium.launch({channel:'chrome', headless:true});
  t.after(() => browser.close());
  const page = await browser.newPage();
  const logs = [];
  const wait = () => waitForVideoUpload(page, line=>logs.push(line), 1100);
  const preview = '<div class=coverControl-demo><img width=90 height=120 src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="></div>';
  await page.setContent('<p>重新上传</p>' + preview + '<p>0% Ai智能推荐封面生成中...</p>');
  await wait();
  await page.setContent('<p>重新上传</p>' + preview + '<p>0%</p><p>AI智能推荐封面生成中...</p>');
  await wait();
  assert.deepEqual(logs, []);
  await page.setContent('<p>重新上传</p>' + preview + '<p>已上传：0%</p>');
  await assert.rejects(wait, /未确认成片就绪/);
  assert.deepEqual(logs, ['视频上传进度 0%']);
  await page.setContent('<p>重新上传</p>' + preview + '<p>已上传：3MB / 41MB</p>');
  await assert.rejects(wait, /未确认成片就绪/);
  await page.setContent('<p>重新上传</p>');
  await assert.rejects(wait, /未确认成片就绪/);
  await page.setContent('<p>视频上传失败</p>');
  await assert.rejects(wait, /视频上传失败/);
});
