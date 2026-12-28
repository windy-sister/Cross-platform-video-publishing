import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';
import {assistantPage,accountPanel,chooseAccount,readIdentity,logoutMismatch,assertNoPendingWork,hasAccountPicker,quickLoginButton} from './account-panel.mjs';

const [port,action,arg] = process.argv.slice(2);
const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
const confirmScript = fileURLToPath(new URL('../../confirm-wechat.ps1', import.meta.url));
const winPs = fs.existsSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
  ? 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
  : 'powershell.exe';

function tryConfirmWechat() {
  if (process.platform !== 'win32' || !fs.existsSync(confirmScript)) return Promise.resolve(false);
  return new Promise(resolve => {
    let settled = false;
    let output = '';
    const child = spawn(winPs, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', confirmScript], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill(); } catch {}
      resolve(false);
    }, 12000);
    child.stdout.on('data', chunk => { output += chunk.toString('utf8'); });
    child.on('error', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(false);
    });
    child.on('close', code => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const line = output.split(/\r?\n/).find(s => s.includes('已按微信授权弹窗'));
      if (line) console.log(line.trim());
      resolve(code === 0);
    });
  });
}

function registeredRole(name) {
  const file=new URL('../../workspace/wechat-accounts.json',import.meta.url);
  if (!fs.existsSync(file)) return '';
  const data=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
  const records=(Array.isArray(data) ? data : data.accounts || []).filter(a=>(typeof a==='string'?a:a?.name||a?.nickname||a?.account)===name);
  if (records.some(r=>r?.removed)) throw new Error('该视频号已从工作台删除');
  if (records.length>1) throw new Error('登记列表里有同名视频号，已停止选号');
  return records[0]?.role || '';
}

async function connect() {
  if (action!=='--switch') {
    if (!/^\d+$/.test(port) || !action) throw new Error('缺少端口或账号');
    return chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:4500});
  }
  for (let attempt=0;attempt<40;attempt++) {
    try {
      const [number,path]=fs.readFileSync(port,'utf8').trim().split(/\r?\n/);
      if (/^\d+$/.test(number) && /^\/devtools\/browser\/[\da-f-]+$/i.test(path)) {
        return await chromium.connectOverCDP('ws://127.0.0.1:'+number+path,{timeout:1500});
      }
    } catch {}
    await pause(250);
  }
  throw new Error('请关闭旧视频号窗口再切换');
}

async function run() {
  const browser = await connect();
  try {
    if (action==='--switch') {
      for (let i=0;i<40;i++) {
        if (browser.contexts().some(c=>c.pages().some(p=>p.url().startsWith('https://channels.weixin.qq.com/')))) break;
        await pause(250);
      }
    }
    const page=assistantPage(browser);
    if (action==='--logout-mismatch') {
      await page.bringToFront();
      const result=await logoutMismatch(page,arg);
      return result==='matched' ? 10 : result==='picker' ? 11 : 0;
    }
    if (action==='--panel') return await hasAccountPicker(page) ? 0 : 1;
    if (action==='--list') {
      const rows=await accountPanel(page,{timeout:18000});
      let accounts=rows.filter(r=>r.role).map(({name,role})=>({name,role}));
      if (!accounts.length) return 3;
      // 平台刷新仅提供现名和角色，保留本机登记的曾用名和其它登录下的账号。
      let data=[];
      if (fs.existsSync(arg)) {
        data=JSON.parse(fs.readFileSync(arg,'utf8').replace(/^\uFEFF/,''));
        const records=Array.isArray(data)?data:data.accounts;
        const removed=records.filter(r=>r?.removed);
        const excluded=new Set(removed.flatMap(r=>[r.name,...(r.previousNames||[])]));
        accounts=accounts.filter(a=>!excluded.has(a.name));
        accounts.push(...removed);
        for (const saved of records.filter(r=>r?.managed)) {
          if (accounts.some(a=>saved.previousNames?.includes(a.name))) throw new Error('刷新列表中出现视频号曾用名，请核对后再更新');
          const found=accounts.filter(a=>a.name===saved.name);
          if (found.length>1) throw new Error('存在同名视频号，已保留原账号记录');
          if (found.length) Object.assign(found[0],saved);
          else accounts.push(saved);
        }
      }
      fs.writeFileSync(arg+'.tmp',JSON.stringify(Array.isArray(data)?accounts:{...data,accounts}));
      fs.renameSync(arg+'.tmp',arg);
      return 0;
    }
    const manual=action==='--switch';
    const target=manual ? arg : action;
    if (!target) return 3;
    const role=registeredRole(target);
    let selectedInSession=false;
    await page.bringToFront();
    await assertNoPendingWork(page);
    if (manual) {
      let deadline=Date.now()+90000;
      let quickRequested=false, quickConfirmed=false, confirmAttempts=0, loggedOut=false, prompted=false;
      while (Date.now()<deadline && !page.isClosed()) {
        const current=await readIdentity(page);
        if (current===target) return 0;
        if (current) {
          if (loggedOut) break; // 重新授权又进入默认号，只尝试一次列表切换。
          const direct=await chooseAccount(page,target,{role,timeout:2000});
          if (direct==='selected') {
            selectedInSession=true;
            break;
          }
          if (direct==='ambiguous') throw new Error('存在同名视频号，未自动选择');
          if (direct==='wrong-role') throw new Error('账号角色与登记不符，未自动选择');
          await assertNoPendingWork(page);
          console.log('账号不符，正在退出当前视频号：'+current);
          const result=await logoutMismatch(page,target);
          if (result==='matched') return 0;
          if (result==='picker') break;
          console.log('已退出当前视频号，请重新登录');
          loggedOut=true;
          quickRequested=quickConfirmed=prompted=false;
          confirmAttempts=0;
          deadline=Date.now()+90000;
          continue;
        }
        if (await hasAccountPicker(page)) break;
        if (!quickRequested) {
          const quick=await quickLoginButton(page);
          if (quick) {
            quickRequested=true;
            quickConfirmed=false;
            confirmAttempts=0;
            await quick.click({timeout:2000});
            console.log('已发起微信快捷登录，正在自动确认微信授权');
            await pause(1200);
            if (await tryConfirmWechat()) {
              quickConfirmed=true;
              console.log('已自动点击微信确认登录');
            }
            confirmAttempts++;
            continue;
          } else if (!prompted) {
            prompted=true;
            console.log('请先在视频号助手扫码登录');
          }
        } else if (!quickConfirmed && confirmAttempts < 5) {
          confirmAttempts++;
          if (await tryConfirmWechat()) {
            quickConfirmed=true;
            console.log('已自动点击微信确认登录');
          }
        }
        await pause(1600);
      }
      if (page.isClosed() || Date.now()>=deadline) return 3;
      console.log('正在切换视频号：'+target);
    }
    if (role) console.log('按登记角色选择视频号：'+role+' · '+target);
    const result=selectedInSession?'selected':await chooseAccount(page,target,{role});
    console.log(result==='selected' ? '已点选目标账号，等待身份核验' :
      result==='ambiguous' ? '存在同名视频号，未自动选择' :
      result==='wrong-role' ? '账号角色与登记不符，未自动选择' : '没有找到可操作的目标账号');
    // 只有完整检查列表后确实找不到目标，才允许批量任务尝试恢复登录。
    if (!manual) return {selected:0,ambiguous:4,missing:5,'wrong-role':6}[result] ?? 3;
    const until=Date.now()+90000;
    let prompted=false;
    while (!page.isClosed() && Date.now()<until) {
      if (await readIdentity(page)===target) {
        console.log('已确认目标视频号：'+target);
        return 0;
      }
      if (!prompted) {
        console.log('请手动切换视频号：'+target);
        prompted=true;
      }
      await pause(1800);
    }
    return 3;
  } finally {
    await browser.close(); // 断开 CDP 连接，保留 Chrome 窗口。
  }
}

run().then(code=>{process.exitCode=code;}).catch(err=>{
  console.error('视频号选号未完成：'+err.message.split('\n')[0]);
  process.exitCode=3;
});
