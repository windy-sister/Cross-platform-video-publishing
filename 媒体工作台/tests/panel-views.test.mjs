import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {chromium} from 'playwright-core';

test('多视图排版（画廊/表格/排期表/数据复盘）、亮暗主题、文案在线编辑与逾期回流', async t => {
  const browser = await chromium.launch({channel:'chrome', headless:true});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:1280, height:820}});
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const panel = path.resolve(import.meta.dirname, '../../.panel');

  const entries = [
    {
      id:'发布中/作品A', name:'作品A', title:'作品A标题测试！', directory:'作品A', state:'发布中',
      ready:true, missing:[], modified:1700000200,
      cover:{url:'/cover.svg'}, cover34:{name:'竖.png',width:1080,height:1440,sha256:'aaa111',url:'/cover.svg'},
      cover43:{name:'横.png',width:1440,height:1080,sha256:'bbb222',url:'/cover.svg'},
      videos:[{name:'成片A.mp4', size:52428800}],
      parsedCopy:{title:'作品A标题测试！', shortTitle:'短标题测试A！', body:'精简正文A。', tags:['车型A','3Q'], tagsText:'#车型A #3Q', warnings:[]},
      suggestedWechat:'运营甲',
      overdueAccounts:[{name:'微信视频号', at:'2026-12-18 21:00'}],
      accounts:[
        {name:'抖音 @demoA', status:'已排期 · 2026-12-20 14:30（北京时间）'},
        {name:'抖音 示例乙', status:'不发布'},
        {name:'微信视频号', status:'运营甲 已排期 · 2026-12-18 21:00（北京时间）'},
      ],
    },
    {
      id:'待发布/作品B', name:'作品B', title:'作品B待发标题！', directory:'作品B', state:'待发布',
      ready:true, missing:[], modified:1700000100,
      cover:{url:'/cover.svg'}, cover34:{name:'竖.png',width:1080,height:1440,sha256:'ccc333',url:'/cover.svg'},
      videos:[{name:'成片B.mp4', size:31457280}],
      parsedCopy:{title:'作品B待发标题！', body:'精简正文B。', tags:['车型B','3Q智能'], tagsText:'#车型B #3Q智能', warnings:[]},
      suggestedWechat:'运营甲',
      overdueAccounts:[],
      accounts:[
        {name:'抖音 @demoA', status:'未提交'},
        {name:'抖音 示例乙', status:'未提交'},
        {name:'微信视频号', status:'运营甲 未提交'},
      ],
    },
  ];

  const overdue = [{id:'发布中/作品A', name:'作品A', state:'发布中', title:'作品A标题测试！', account:'微信视频号', at:'2026-12-18 21:00'}];
  const savedCopies = [];
  let settledCount = 0;

  await page.route('**/*', route => {
    const req = route.request();
    const {pathname} = new URL(req.url());
    if (pathname === '/api/pool') {
      return route.fulfill({json:{
        now:'2026-12-19T10:00:00+08:00',
        entries, overdue, issues:[], requiredCovers:['34'], wechatSwitch:true, publishPageLogin:true,
        counts:{待发布:1, 发布中:1, 已经发布:0}, quota:{suggestedSlots:[]},
      }});
    }
    if (pathname === '/api/workbench/status') {
      return route.fulfill({json:{
        installed:true, bridgeReady:true, desktopReady:true, accounts:['运营甲'],
        douyin:{ready:true, accounts:[{key:'demoA',label:'抖音 @demoA'},{key:'demoB',label:'抖音 示例乙'}]},
        activeRun:{id:'r1', action:'publish', entryId:'发布中/作品A', account:'运营甲', status:'running', logTail:'封面3:4 已上传'},
      }});
    }
    if (pathname === '/api/analytics/summary') {
      return route.fulfill({json:{installed:true, hasData:true, generatedAt:'2026-12-19 09:30', accountCount:1, workCount:12, totalPlays:68400, totalLikes:2150}});
    }
    if (pathname === '/analytics/') {
      return route.fulfill({contentType:'text/html', body:'<!doctype html><title>复盘</title><body>复盘看板</body>'});
    }
    if (pathname === '/api/entry/copy' && req.method() === 'POST') {
      const payload = req.postDataJSON();
      savedCopies.push(payload);
      entries[1].title = payload.title;
      entries[1].parsedCopy.title = payload.title;
      entries[1].parsedCopy.body = payload.body;
      return route.fulfill({json:{ok:true, entryId:payload.entryId, title:payload.title, parsedCopy:entries[1].parsedCopy}});
    }
    if (pathname === '/api/entry/settle-overdue' && req.method() === 'POST') {
      settledCount++;
      overdue.length = 0;
      entries[0].overdueAccounts = [];
      return route.fulfill({json:{ok:true, settled:1, updatedEntries:['发布中/作品A'], archivedEntries:[]}});
    }
    if (pathname === '/cover.svg') {
      return route.fulfill({contentType:'image/svg+xml', body:'<svg xmlns="http://www.w3.org/2000/svg" width="90" height="120"/>'});
    }
    if (/^\/(panel\.css|panel\.js)?$/.test(pathname)) {
      return route.fulfill({path:path.join(panel, pathname === '/' ? 'index.html' : pathname.slice(1))});
    }
    return route.fulfill({status:404});
  });

  await page.goto('http://127.0.0.1:38180/');
  await page.locator('.work').first().waitFor();

  // 1. 环境胶囊、6 步进度条、多账号卡片胶囊与双封面角标
  assert.match(await page.locator('#env-status').innerText(), /双端就绪/);
  assert.equal(await page.locator('#wb-banner .run-step').count(), 6);
  assert.equal(await page.locator('#wb-banner .run-step[data-state=active]').innerText(), '4\n封面设置');
  const card = page.locator('.work').first();
  assert.equal(await card.locator('.target-icon').count(), 2);
  assert.match(await card.locator('.work-title').getAttribute('title'), /@demoA · 12-20 14:30/);
  assert.match(await card.locator('.target-icon[data-state=overdue]').getAttribute('aria-label'), /运营甲 · 已到点/);
  await page.click('[data-view="table"]');
  assert.match(await card.locator('.work-matrix').innerText(), /运营甲 · 已到点/);
  await page.click('[data-view="grid"]');

  // 2. 亮暗主题切换
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
  await page.click('#theme-toggle');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
  await page.click('#theme-toggle');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');

  // 3. 逾期排期一键确认回流
  assert.equal(await page.locator('#overdue-bar').isVisible(), true);
  page.once('dialog', dlg => dlg.accept());
  await page.locator('#overdue-bar').getByText('一键确认已发布并归档').click();
  await page.waitForFunction(() => document.getElementById('overdue-bar')?.hidden === true);
  assert.equal(settledCount, 1);

  // 4. 切换表格视图、排期日历矩阵与数据复盘视图（验证各屏宽无横向溢出）
  await page.click('#view-switch [data-view=table]');
  assert.equal(await page.locator('#works').getAttribute('data-layout'), 'table');
  for (const width of [320, 375, 768, 1280]) {
    await page.setViewportSize({width, height:820});
    const over = await page.evaluate(() => [...document.querySelectorAll('.queue,.work,.filters')].filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 2).map(el => el.className));
    assert.deepEqual(over, []);
  }
  await page.setViewportSize({width:1280, height:820});

  await page.click('#view-switch [data-view=schedule]');
  await page.locator('#schedule-board .sched-table').waitFor();
  assert.match(await page.locator('#schedule-board').innerText(), /作品A标题测试/);

  await page.click('#view-switch [data-view=analytics]');
  await page.locator('#analytics-board .kpi-card').first().waitFor();
  assert.match(await page.locator('#analytics-board').innerText(), /68,400/);

  // 5. 切回画廊视图，测试抽屉上下条切换与在线编辑文案
  await page.click('#view-switch [data-view=grid]');
  await page.locator('.work-summary').first().click();
  assert.equal(await page.locator('#detail-title').textContent(), '作品A标题测试！');
  await page.click('#detail-next');
  assert.equal(await page.locator('#detail-title').textContent(), '作品B待发标题！');
  await page.locator('.copy').getByText('编辑文案').click();
  const titleInput = page.locator('.copy-editor input').first();
  await titleInput.fill('作品B在线改后标题！');
  await page.locator('.copy-editor').getByText('保存文案').click();
  await page.waitForFunction(() => document.getElementById('detail-title')?.textContent === '作品B在线改后标题！');
  assert.equal(savedCopies.length, 1);
  assert.equal(savedCopies[0].title, '作品B在线改后标题！');

  assert.deepEqual(errors, []);
});
