// 每次刷新作品列表，只对到期或有变化的作品读取明细。每条明细单独提交，支持跨进程恢复。
import fs from 'node:fs';
import path from 'node:path';

const hour=3600000;
export function intervalFor(date,now) {
  const age=now-Date.parse(String(date).slice(0,16).replace(' ','T')+'+08:00');
  if (!Number.isFinite(age) || age<24*hour) return hour/2;
  return age<7*24*hour?3*hour:age<30*24*hour?24*hour:7*24*hour;
}

export function priority(work,old,now) {
  if (old?.detailPending) return .5; // 先读尚未尝试的作品，避免每轮都卡在同一批。
  if (!old?.checkedAt || old.checkedAt>now) return 4;
  const base=old.checkedPlays;
  if (base!=null && work.plays-base>=Math.max(100,base*.2)) return 2;
  return now-old.checkedAt>=intervalFor(work.date,now)?1:0;
}

function previous(file,platform,key,label,identity) {
  try {
    const time=Math.min(Date.now(),fs.statSync(file).mtimeMs);
    const data=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
    const owner=data.account;
    if (!data.insightsVersion || (platform==='wechat'?
        owner.finder!==label || owner.finderId!==identity : owner.label!==label || owner.key!==key)) return [];
    return data.works.filter(w=>!w.detailPending && w.play3s!=null)
      .map(w=>({id:w.id,play3s:w.play3s,play3sSource:w.play3sSource,checkedAt:time,checkedPlays:w.plays}));
  } catch {return [];}
}

function transaction(db,fn) {
  db.exec('BEGIN IMMEDIATE');
  try {fn();db.exec('COMMIT');} catch (err) {db.exec('ROLLBACK');throw err;}
}

export async function syncDetails({directory,platform,key,label,identity='',snapshot,works,targets,verify,
                                  read,log=()=>{},now=Date.now,delay=250}) {
  const {DatabaseSync}=await import('node:sqlite');
  fs.mkdirSync(directory,{recursive:true});
  const db=new DatabaseSync(path.join(directory,'insights.sqlite'));
  const account=JSON.stringify([platform,key,label]);
  const check=()=>{
    if (process.env.WORKBENCH_STOP_FILE && fs.existsSync(process.env.WORKBENCH_STOP_FILE))
      throw Error('已停止，保留采集进度');
  };
  try {
    db.exec('PRAGMA busy_timeout=8000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS accounts(account TEXT PRIMARY KEY, owner TEXT, updated INTEGER, finished INTEGER);'+
      'CREATE TABLE IF NOT EXISTS works(account TEXT,id TEXT,body TEXT,PRIMARY KEY(account,id));'+
      'CREATE TABLE IF NOT EXISTS daily(account TEXT,day TEXT,plays INTEGER,interactions INTEGER,follows INTEGER,PRIMARY KEY(account,day))');
    check();
    await verify();
    const start=now(),old=new Map(),queue=[];
    const owner=db.prepare('SELECT owner FROM accounts WHERE account=?').get(account);
    if (targets.length && owner?.owner===identity) {
      for (const {id,body} of db.prepare('SELECT id,body FROM works WHERE account=?').all(account))
        old.set(id,JSON.parse(body));
    } else if (targets.length && !owner && snapshot) {
      for (const row of previous(snapshot,platform,key,label,identity)) old.set(String(row.id),row);
    }
    for (const target of targets) {
      const w=target.work,prior=old.get(String(w.id));
      if (w.play3s!=null || !(w.plays>0)) continue;
      if (prior) {
        for (const k of ['checkedAt','checkedPlays','detailPending']) w[k]=prior[k];
        if (prior.play3s!=null) {
          w.play3s=prior.play3s;
          w.play3sSource=prior.play3sSource;
        }
      }
      const rank=priority(w,prior,start);
      if (rank) queue.push({target,rank});
    }
    queue.sort((a,b)=>b.rank-a.rank || String(b.target.work.date).localeCompare(String(a.target.work.date)));
    const save=db.prepare('INSERT OR REPLACE INTO works VALUES(?,?,?)');
    const put=w=>save.run(account,String(w.id),JSON.stringify(w));
    transaction(db,()=>{
      if (owner && owner.owner!==identity) db.prepare('DELETE FROM daily WHERE account=?').run(account);
      db.prepare('INSERT OR REPLACE INTO accounts VALUES(?,?,?,0)').run(account,identity,start);
      db.prepare('DELETE FROM works WHERE account=?').run(account);
      works.forEach(put);
    });
    log('已读取 '+works.length+' 条作品'+(targets.length?' · 待读取 '+queue.length+' 条留存':''));
    let failures=0,consecutive=0;
    for (const [i,{target}] of queue.entries()) {
      check();
      const w=target.work;
      const candidate={...w,play3s:null};
      delete candidate.play3sSource;
      log('读取留存 '+(i+1)+' / '+queue.length);
      if (i && delay) await new Promise(resolve=>setTimeout(resolve,delay));
      check();
      try {
        await read({...target,work:candidate});
      } catch (err) {
        if (!err.recoverable) throw err;
        failures++;
        w.detailPending=true;
        put(w);
        log('本条待补采 · '+err.message,'WARN');
        if (++consecutive>=3) throw Error('连续三条明细异常，停止采集 · '+err.message);
        continue;
      }
      consecutive=0;
      Object.assign(w,candidate,{checkedAt:now(),checkedPlays:w.plays});
      if (w.play3s==null) delete w.play3sSource;
      delete w.detailPending;
      put(w);
    }
    check();
    await verify();
    const finished=now(),day=new Date(finished+8*hour).toISOString().slice(0,10);
    const rows=works.filter(w=>!w.scheduled && /^(正常|已发布|发布成功|已发表|仅自己可见|1)$/.test(w.status));
    const sum=fields=>{
      const values=rows.map(w=>fields.map(f=>w[f])).flat();
      return values.length && values.every(Number.isFinite)?values.reduce((a,b)=>a+b,0):null;
    };
    transaction(db,()=>{
      db.prepare('INSERT OR REPLACE INTO daily VALUES(?,?,?,?,?)').run(account,day,sum(['plays']),
        sum(['likes','comments','forwards','favs']),sum(['followGain']));
      db.prepare('UPDATE accounts SET updated=?,finished=? WHERE account=?').run(finished,failures?0:1,account);
    });
    if (failures) log('待补采明细 '+failures+' 条');
  } finally {db.close();}
}
