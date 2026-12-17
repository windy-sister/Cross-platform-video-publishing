import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { fetchPostPage, normalizeCopy, readFinderIdentity } from './online-check.mjs';
import { parseCopyText } from './read-copy.mjs';

const root = import.meta.dirname;
const workspace = path.join(root, 'workspace');
const origin = 'https://channels.weixin.qq.com';
const hash = text => createHash('sha256').update(text).digest('hex');

function readReceipt(job, finderId) {
  const folder = path.join(workspace, 'publish-history', hash(finderId));
  if (!fs.existsSync(folder)) return null;
  const receipts = [];
  for (const file of fs.readdirSync(folder).filter(name => name.endsWith('.json'))) {
    const record = JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'));
    if (record.confirmed && record.account === job.account && record.finderId === finderId &&
        path.basename(record.dir || '') === job.name) receipts.push(record);
  }
  if (receipts.length > 1) throw new Error('同一作品有多份发表回执，请在视频号助手核对。');
  return receipts[0];
}

export async function locatePost(readPage, copy, receipt) {
  const expected = normalizeCopy(parseCopyText(copy).desc);
  const matches = [];
  const seen = new Set();
  for (let number = 1; number <= 50; number++) {
    const { rows, total } = await readPage(number);
    for (const row of rows) {
      if (!row.id || seen.has(row.id)) throw new Error('作品分页异常，请刷新后再试。');
      seen.add(row.id);
      const text = normalizeCopy(row.text);
      // 老版回执只保留实际发表正文的前 60 个字符。
      const sameReceipt = receipt?.desc?.length === 60 && row.text.startsWith(receipt.desc);
      if ((expected && text === expected) || sameReceipt) matches.push({ ...row, number });
    }
    if (rows.length < 20 || seen.size === Number(total)) {
      if (total != null && seen.size !== Number(total)) throw new Error('作品列表不完整。');
      if (matches.length !== 1 || Number(matches[0].status) !== 1)
        throw new Error('未能唯一匹配已发表作品，请核对账号、正文和发表状态。');
      return matches[0];
    }
  }
  throw new Error('作品列表超过核对范围，请在助手中手动处理。');
}

async function checkAccount(page, account, finderId) {
  if (new URL(page.url()).origin !== origin) throw new Error('请返回视频号助手并登录。');
  const warning = page.getByText(/请完成安全验证|操作过于频繁|拖动.*滑块|访问过于频繁/).first();
  if (await warning.isVisible()) throw new Error('平台要求验证或限制操作，请手动处理。');
  const who = await page.evaluate(readFinderIdentity);
  if (!who.finderId || who.finder !== account || (finderId && who.finderId !== finderId))
    throw new Error('当前视频号与所选账号不一致或登录已失效。');
  return who.finderId;
}

export async function chooseFinder(page, account) {
  const rows = page.locator('.finder-item').filter({visible:true});
  const matches = [];
  for (const row of await rows.all()) {
    const lines = (await row.innerText()).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const role = /^(管理员|管理者|运营者)$/;
    if (lines.some(line => role.test(line)) && lines.find(line => !role.test(line)) === account) matches.push(row);
  }
  if (matches.length > 1) throw new Error('发现同名账号，请在视频号助手手动核对。');
  if (!matches.length) return false;
  await matches[0].click({timeout:4000});
  return true;
}

async function waitForLogin(page, account) {
  console.log('请在 Chrome 中登录并选择「' + account + '」，等待时间为 2 分钟。');
  const deadline = Date.now() + 120000;
  let selected = false;
  while (Date.now() < deadline && !page.isClosed()) {
    if (!selected && page.url().startsWith(origin + '/')) {
      selected = await chooseFinder(page, account);
    }
    if (page.url().startsWith(origin + '/platform')) {
      const who = await page.evaluate(readFinderIdentity).catch(() => null);
      if (who?.finderId && who.finder === account) return who.finderId;
    }
    await delay(2000);
  }
  throw new Error('登录窗口已关闭或账号核对超时。');
}

const panelSelector = '[role=dialog], .weui-desktop-dialog, .ant-drawer-content, .comment-panel, .comment-drawer, .comment-dialog';
const rowSelector = 'tr, [role=row], .post-item, .feed-item, .video-item';
const commentSelector = '.comment-item, [data-comment-id], [role=listitem], .comment-list-item';

async function openComments(page, post) {
  const excerpt = normalizeCopy(post.text).slice(0, 32);
  if (!excerpt) throw new Error('没有可核对的作品正文。');
  for (const frame of page.frames()) {
    if (!frame.url().startsWith(origin + '/')) continue;
    const rows = frame.locator(rowSelector).filter({ hasText: excerpt, visible: true });
    if (await rows.count() !== 1) continue;
    const trigger = rows.getByText(/^(?:查看|管理)?评论(?:管理)?(?:\s*[（(]?\d+[）)]?)?$/)
      .or(rows.getByRole('button', { name: /^评论(?:管理)?$/ })).filter({ visible: true });
    if (await trigger.count() === 1) await trigger.click();
    break;
  }
  console.log('请在作品列表第 ' + post.number + ' 页打开对应作品的评论区，等待识别（90 秒）。');
  const deadline = Date.now() + 90000;
  while (!page.isClosed() && Date.now() < deadline) {
    const candidates = [];
    for (const frame of page.frames()) {
      if (!frame.url().startsWith(origin + '/')) continue;
      const panels = frame.locator(panelSelector).filter({ visible: true });
      for (const panel of await panels.all()) {
        const id = await panel.getAttribute('data-post-id');
        if (id ? id === post.id : await panel.getByText(post.text, {exact: true}).count() === 1)
          candidates.push(panel);
      }
    }
    if (candidates.length === 1) return candidates[0];
    await delay(600);
  }
  throw new Error('评论区未提供可核对的作品 ID 或完整正文，请改用客户端填写。');
}

export async function handleComment(panel, job, post, finderId, verify, history) {
  const target = job.replyTo
    ? panel.getByText(job.replyTo, {exact: true}).filter({visible:true})
      .locator('xpath=ancestor::*[@data-comment-id or @role="listitem" or contains(@class,"comment-item") or contains(@class,"comment-list-item")][1]')
    : panel;
  if (await target.count() !== 1) throw new Error('原评论缺失或重复，请核对原文。');
  if (job.replyTo) await target.getByText('回复', {exact: true}).click();
  const editor = target.locator('textarea, [contenteditable=true], input[type=text]').filter({visible: true});
  await editor.first().waitFor({timeout: 5000}).catch(() => {});
  if (await editor.count() !== 1 || !await editor.isEditable())
    throw new Error('未找到唯一可编辑的评论框，请使用客户端，或选择一条现有评论进行回复。');
  if (!job.replyTo && /回复/.test((await editor.getAttribute('placeholder')) || ''))
    throw new Error('当前为回复框，请退出回复后重试。');
  const value = () => editor.evaluate(el => el.value ?? el.innerText);
  if ((await value()).trim()) throw new Error('评论框已有草稿，请先处理。');
  await verify();
  if (job.action === 'check') {
    console.log('账号、已发表作品和评论框核对通过，未输入或发送评论。');
    return;
  }
  const existing = panel.locator(commentSelector).getByText(job.text, {exact:true});
  if (await existing.count()) throw new Error('评论区已有相同文字，请核对后再操作。');
  const file = path.join(history, hash(JSON.stringify([finderId, post.id, normalizeCopy(job.replyTo), normalizeCopy(job.text)])) + '.json');
  if (fs.existsSync(file)) throw new Error('这条评论已有本地提交记录，请在助手中核验。');
  await editor.fill(job.text);
  const send = target.getByRole('button', { name: /^(发送|发表|发表评论|提交回复)$/ }).filter({visible:true});
  if (await send.count() !== 1 || !await send.isEnabled()) throw new Error('未找到唯一可用的评论发送按钮。');
  await verify();
  if ((await value()).trim() !== job.text || await existing.count()) throw new Error('评论内容已变化，请重新核对。');
  fs.mkdirSync(history, {recursive:true});
  const receipt = { postId: post.id, time: new Date().toISOString(), status: 'pending' };
  fs.writeFileSync(file, JSON.stringify(receipt), {flag:'wx'});
  try {
    await send.click({timeout: 4000});
    const posted = panel.locator(commentSelector).filter({visible: true})
      .filter({hasText:job.account}).getByText(job.text, {exact:true});
    await posted.first().waitFor({timeout: 10000});
    await verify();
    fs.writeFileSync(file, JSON.stringify({...receipt, status:'visible'}));
    console.log('已在评论列表中看到对应账号和评论。');
  } catch {
    console.error('已尝试发送，结果待核验。请检查视频号助手，系统已阻止重复提交。');
    process.exitCode = 2;
  }
}

async function runAssistant(job) {
  const { chromium } = await import('playwright-core');
  const profile = path.join(root, '.browser', 'comments-' + hash(job.account).slice(0, 16));
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: job.chrome, headless: false, viewport: null, timeout: 20000,
  });
  try {
    const page = context.pages()[0] || await context.newPage();
    page.setDefaultTimeout(6000);
    await page.goto(origin + '/platform/post/list', {waitUntil:'domcontentloaded', timeout:30000});
    const finderId = await waitForLogin(page, job.account);
    if (job.action === 'login') {
      await checkAccount(page, job.account, finderId);
      console.log('已核对视频号助手登录账号「' + job.account + '」，下次操作将复用此浏览器配置。');
      return;
    }
    if (!page.url().includes('/platform/post/list')) {
      await page.goto(origin + '/platform/post/list', {waitUntil:'domcontentloaded', timeout:30000});
    }
    await checkAccount(page, job.account, finderId);
    const readPage = number => page.evaluate(fetchPostPage, {account: finderId, page: number});
    const post = await locatePost(readPage, job.copy, readReceipt(job, finderId));
    const panel = await openComments(page, post);
    const verify = async () => {
      await checkAccount(page, job.account, finderId);
      const id = await panel.getAttribute('data-post-id');
      if (!await panel.isVisible() || (id ? id !== post.id : !await panel.getByText(post.text, {exact:true}).isVisible()))
        throw new Error('当前作品已变化，已停止。');
    };
    await handleComment(panel, job, post, finderId, verify, path.join(workspace, 'comment-history'));
  } finally {
    await context.close();
  }
}

async function main() {
  const job = JSON.parse(fs.readFileSync(0, 'utf8'));
  if (['login','check','send'].includes(job.action)) return runAssistant(job);
  const result = spawnSync('powershell.exe', ['-NoProfile','-NonInteractive','-ExecutionPolicy','RemoteSigned',
    '-File',path.join(root,'channels-desktop.ps1')], {
    input:JSON.stringify(job), encoding:'utf8', windowsHide:true, timeout:20000,
  });
  if (result.error) throw new Error('微信窗口响应超时，请检查桌面。');
  if (result.stdout) console.log(result.stdout.trim());
  if (result.status !== 0) throw new Error(result.stderr.trim() || '微信客户端操作未完成。');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error('互动停止 · ' + error.message.split('\n')[0]);
    process.exitCode = 1;
  });
}
