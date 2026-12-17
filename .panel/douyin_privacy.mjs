import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

const rule='[*.]douyin.com,*';
const blocked=2;
const warning='未确认抖音网页定位已禁用，请关闭该账号的专用 Chrome 窗口后重试';

// 只在专用 Chrome 启动前写入。保留其它域名和权限，避免仅在调试连接存在时禁用定位。
export function prepareLocationPrivacy(profileDir,{readOnly=false}={}) {
  const dir=path.join(profileDir,'Default');
  const file=path.join(dir,'Preferences');
  const raw=fs.existsSync(file) ? fs.readFileSync(file,'utf8') : null;
  // Chrome 会存储超过 JS 安全整数范围的计数或时间戳，保留其原始字面值。
  const prefs=raw===null ? {} : JSON.parse(raw,(_key,value,context)=>{
    if (typeof value!=='number' || Number.isSafeInteger(value)) return value;
    if (!context?.source || !JSON.rawJSON) throw new Error('当前 Node 版本无法无损保存 Chrome 配置');
    return JSON.rawJSON(context.source);
  });
  const profile=prefs.profile ??= {};
  const settings=profile.content_settings ??= {};
  const exceptions=settings.exceptions ??= {};
  const geo=exceptions.geolocation ??= {};
  const keys=[rule,...Object.keys(geo).filter(k=>{
    const site=k.split(',')[0];
    return /^(?:https?:\/\/)?(?:\[\*\]\.|(?:[a-z0-9-]+\.)*)douyin\.com(?::(?:\d+|\*))?$/i.test(site);
  })];
  let changed=false;
  for (const key of new Set(keys)) {
    if (geo[key]?.setting===blocked) continue;
    if (readOnly) throw new Error(warning);
    geo[key]={setting:blocked};
    changed=true;
  }
  if (!changed) return;
  fs.mkdirSync(dir,{recursive:true});
  const temp=path.join(dir,'Preferences.'+randomUUID()+'.tmp');
  try {
    fs.writeFileSync(temp,JSON.stringify(prefs),{flag:'wx',mode:0o600});
    if ((fs.existsSync(file) ? fs.readFileSync(file,'utf8') : null)!==raw) throw new Error(warning);
    fs.renameSync(temp,file);
  } finally {
    fs.rmSync(temp,{force:true});
  }
}

export async function verifyLocationPrivacy(cdp) {
  const denied=await cdp.evalJs(
    "(async()=>location.origin==='https://creator.douyin.com' && (await navigator.permissions.query({name:'geolocation'})).state==='denied')()"
  ).catch(()=>false);
  if (!denied) throw new Error(warning);
}
