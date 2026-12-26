// 只连接工作台持久化目录记录的那一个浏览器，不根据端口猜测窗口。
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {chromium} from 'playwright-core';
import {assistantPage,assertNoPendingWork} from './tools/sph/account-panel.mjs';

const [action,profile,port]=process.argv.slice(2);
async function main() {
  const [current,endpoint]=readFileSync(join(profile,'DevToolsActivePort'),'utf8').trim().split(/\r?\n/);
  const retained=readFileSync(join(profile,'workbench-session'),'utf8').trim();
  if (current!==port || endpoint!==retained || !/^\d{1,5}$/.test(port) || +port<1 || +port>65535 ||
      !/^\/devtools\/browser\/[a-f0-9-]+$/i.test(endpoint)) throw new Error('视频号窗口标识已变化');
  const browser=await chromium.connectOverCDP('ws://127.0.0.1:'+port+endpoint,{timeout:4000});
  const page=assistantPage(browser);
  if (browser.contexts().flatMap(c=>c.pages()).length!==1) throw new Error('请只保留一个视频号助手标签页');
  await assertNoPendingWork(page);
  if (action==='close') {
    const session=await browser.newBrowserCDPSession();
    await session.send('Browser.close');
  } else if (action!=='reuse') throw new Error('未知窗口操作');
  // 进程断开 CDP 即可，复用时不关闭浏览器、不导航、不触发登录。
}
setTimeout(()=>{ console.error('视频号窗口核验超时'); process.exit(1); },9000).unref();
main().then(()=>process.exit(0)).catch(err=>{
  console.error('视频号窗口核验失败：'+err.message.split('\n')[0]);
  process.exit(1);
});
