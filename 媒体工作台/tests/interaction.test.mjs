import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { locatePost, handleComment, chooseFinder } from '../interact.mjs';
import { fetchPostPage } from '../online-check.mjs';

const post = { id:'video-1', status:1, text:'一条测试视频' };
const job = { account:'作者甲', action:'send', text:'你会怎么选？', replyTo:'' };
const copy = '标题：测试\n发布正文：\n一条测试视频';

test('只接受唯一且已发表的作品', async () => {
  const reader = rows => async () => ({ rows, total:rows.length });
  assert.equal((await locatePost(reader([post]), copy)).id, post.id);
  await assert.rejects(locatePost(reader([{...post, status:2}]), copy), /唯一/);
  await assert.rejects(locatePost(reader([post, {...post, id:'other'}]), copy), /唯一/);
});

test('本地 Playwright 评论、回复、查重与账号变化', async t => {
  const history = fs.mkdtempSync(path.join(os.tmpdir(), 'channel-fixture-'));
  t.after(() => fs.rmSync(history, {recursive:true, force:true}));
  const browser = await chromium.launch({channel:'chrome', headless:true});
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('**/*', route => {
    if (route.request().method() === 'POST') {
      const data = route.request().postDataJSON();
      assert.equal(data.currentPage, 1);
      assert.equal(data._log_finder_id, 'test-id');
      return route.fulfill({json:{errCode:0,data:{totalCount:1,list:[{objectId:post.id,desc:post.text,status:1}]}}});
    }
    return route.fulfill({contentType:'text/html', body:'<html></html>'});
  });
  await page.goto('https://fixture.invalid/');
  await page.setContent('<button class="finder-item" onclick="this.dataset.chosen=1">作者甲乙<br>运营者</button>' +
    '<button class="finder-item" onclick="this.dataset.chosen=1">作者甲<br>管理员</button>');
  assert.equal(await chooseFinder(page, '作者'), false);
  assert.equal(await chooseFinder(page, '作者甲'), true);
  assert.deepEqual(await page.locator('[data-chosen]').allInnerTexts(), ['作者甲\n管理员']);
  await page.setContent('<button class="finder-item">同名<br>管理员</button>'.repeat(2));
  await assert.rejects(chooseFinder(page, '同名'), /同名账号/);
  const result = await page.evaluate(fetchPostPage, {account:'test-id', page:1});
  assert.equal(result.rows[0].id, post.id);
  const fixture = async () => page.setContent(`
    <section role="dialog">
      <div class="comment-item"><span>原评论</span><button onclick="this.nextElementSibling.hidden=false">回复</button>
        <div hidden><textarea></textarea><button onclick="publish(this)">发送</button></div>
      </div>
      <textarea></textarea><button onclick="publish(this)">发表</button>
    </section>
    <script>
      function publish(button) {
        const row = document.createElement('div');
        row.className = 'comment-item';
        row.innerHTML = '<b>作者甲</b><span></span>';
        row.lastChild.textContent = button.previousElementSibling.value;
        document.querySelector('section').append(row);
        button.previousElementSibling.value = '';
      }
    </script>`);
  const panel = page.getByRole('dialog');
  const run = (options, verify = async () => {}) =>
    handleComment(panel, {...job, ...options}, post, 'test-id', verify, history);
  await fixture();
  await run({action:'check'});
  assert.deepEqual(fs.readdirSync(history), []);
  let checks = 0;
  await assert.rejects(run({}, async () => { if (++checks === 2) throw new Error('身份变化'); }), /身份变化/);
  assert.equal(await panel.locator('.comment-item').count(), 1);
  await fixture();
  await run({});
  assert.equal(await panel.locator('.comment-item').count(), 2);
  await assert.rejects(run({}), /相同文字/);
  await fixture();
  await assert.rejects(run({}), /本地提交记录/);
  await run({replyTo:'原评论', text:'谢谢你的建议'});
  assert.equal(fs.readdirSync(history).length, 2);
});
