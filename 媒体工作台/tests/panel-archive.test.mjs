import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright-core';

test('批量归档 · 临时发布池中移动未提交、缺素材和部分发布的作品，保留账号状态',async t=>{
  const root=mkdtempSync(path.join(tmpdir(),'archive-panel-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const names=['待发布/测试A','发布中/测试B','待发布/保留C','已经发布/存档D'];
  const ledger=path.join(root,'发布管理.md');
  let table='## 发布台账\n| 作品 | 素材目录 | 抖音 @demoA | 抖音 示例乙 | 微信视频号 | 备注 |\n| --- | --- | --- | --- | --- | --- |\n';
  for(const id of names){
    const title=id.split('/')[1];
    mkdirSync(path.join(root,id),{recursive:true});
    writeFileSync(path.join(root,id,'成片.mp4'),title);
    table+='| '+title+' | '+id+' | '+(title==='测试B'?'已发布':'未提交')+' | 不发布 | 未提交 | 保留原文 |\n';
  }
  writeFileSync(ledger,table);
  // 仅在临时池中启动本地 HTTP 服务，随机端口，关闭 stdin 后退出。
  const script=[
    'import server,sys,threading,pathlib',
    'server.DOUYIN_ACCOUNTS=server.read_account_config(server.HERE/"douyin-accounts.example.json")',
    'server.ACCOUNTS=tuple(a["label"] for a in server.DOUYIN_ACCOUNTS.values())+("微信视频号",)',
    's=server.PanelServer(("127.0.0.1",0),server.Panel)',
    's.pool=pathlib.Path(sys.argv[1]).resolve()',
    's.allowed_hosts={"127.0.0.1:"+str(s.server_port)}',
    'threading.Thread(target=s.serve_forever,daemon=True).start()',
    'print(s.server_port,flush=True)',
    'sys.stdin.read()',
    's.shutdown();s.server_close()',
  ].join('\n');
  const proc=spawn('py',['-3','-X','utf8','-c',script,root],{
    cwd:path.resolve(import.meta.dirname,'../../.panel'),windowsHide:true,
  });
  const exit=once(proc,'exit');
  t.after(async()=>{proc.stdin.end();await exit;});
  const [line]=await Promise.race([once(proc.stdout,'data'),exit]);
  const port=Number(line);
  assert.ok(port>0);
  const base='http://127.0.0.1:'+port;
  const browser=await chromium.launch({channel:'chrome',headless:true});
  const page=await browser.newPage();
  page.setDefaultTimeout(4000);
  const calls=[],errors=[];
  let activeRun = null;
  page.on('pageerror',err=>errors.push(err.message));
  await page.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==base) return route.abort();
    if(url.pathname==='/api/workbench/status' && activeRun) return route.fulfill({json:{activeRun}});
    if(req.method()==='POST'){
      calls.push(url.pathname);
      if(url.pathname!=='/api/entry/move') return route.abort();
    }
    return route.continue();
  });
  try{
    await page.goto(base+'/#library');
    await page.click('[data-view=grid]');
    const click=selector=>page.locator(selector).click();
    await click('#archive-start');
    assert.equal(await page.locator('.work').count(),3);
    assert.deepEqual(await page.locator('#tabs button').allTextContents(),['全部3','待发布2','发布中1','已发布0']);
    assert.equal(await page.locator('.archive-pick input').count(),3);
    await click('#archive-all');
    await page.locator('#search').fill('测试');
    assert.deepEqual(await page.locator('#tabs button').allTextContents(),['全部2','待发布1','发布中1','已发布0']);
    assert.equal(await page.locator('.archive-pick input:checked').count(),2);
    await click('.archive-pick:has-text("测试A")');
    assert.equal(await page.locator('#archive-all').evaluate(el=>el.indeterminate),true);
    await click('#archive-all');
    for(const width of [360,768,1024,1366]){
      await page.setViewportSize({width,height:820});
      assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('.queue,.filters,.archive-bar,.work,.archive-pick')]
        .filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className)),[]);
    }
    page.once('dialog',dlg=>dlg.dismiss());
    await click('#archive-submit');
    assert.deepEqual(calls,[]);
    activeRun={id:'busy',entryId:names[0],action:'publish',title:'测试A',status:'running'};
    await page.locator('.archive-pick:has-text("测试B") input').uncheck();
    page.once('dialog',dlg=>dlg.accept());
    await click('#archive-submit');
    await page.getByText(/任务正在执行，请结束后重试/).waitFor();
    assert.deepEqual(calls,[]);
    activeRun=null;
    await click('#archive-dismiss');
    await click('#archive-all');
    // 在用户选择后模拟同名目标目录冲突。保留失败项，下次只重试失败项。
    const conflict=path.join(root,'已经发布/测试A');
    mkdirSync(conflict);
    page.once('dialog',dlg=>dlg.accept());
    await click('#archive-submit');
    await page.getByText(/1 条未确认/).waitFor();
    assert.equal(await page.locator('.archive-pick input:checked').count(),1);
    assert.ok(existsSync(path.join(root,'待发布/测试A/成片.mp4')));
    assert.ok(existsSync(path.join(root,'已经发布/测试B/成片.mp4')));
    rmSync(conflict,{recursive:true});
    page.once('dialog',dlg=>dlg.accept());
    await click('#archive-submit');
    await page.getByText(/各账号发布记录保持不变/).waitFor();
    for(const platform of ['all','wechat','douyin']) {
      await click('#platforms [data-platform='+platform+']');
      await click('[data-filter="待发布"]');
      assert.equal(await page.locator('.work').count(),0);
      await click('[data-filter="已经发布"]');
      assert.equal(await page.locator('.work').count(),2);
      assert.equal(await page.locator('#archive-start').isVisible(),false);
      assert.equal(await page.locator('.row-actions .primary:enabled').count(),0);
    }
    assert.deepEqual(calls,Array(3).fill('/api/entry/move'));
    assert.equal(readFileSync(ledger,'utf8').replaceAll('\r',''),table
      .replace('待发布/测试A','已经发布/测试A').replace('发布中/测试B','已经发布/测试B'));
    for(const id of ['已经发布/测试A','已经发布/测试B','待发布/保留C','已经发布/存档D']){
      assert.equal(readFileSync(path.join(root,id,'成片.mp4'),'utf8'),id.split('/')[1]);
    }
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});
