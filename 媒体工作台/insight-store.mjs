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
  if (!old?.checkedAt || old.checkedAt>now) return 4;
  if (old.checkedComments!==work.comments) return 3;
  const base=old.checkedPlays;
  if (base!=null && work.plays-base>=Math.max(100,base*.2)) return 2;
  return now-old.checkedAt>=intervalFor(work.date,now)?1:0;
}

function previous(file,platform,label,identity) {
  try {
    const time=Math.min(Date.now(),fs.statSync(file).mtimeMs);
    const data=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
    const owner=data.account;
    if (!data.insightsVersion || (platform==='wechat'?
        owner.finder!==label || owner.finderId!==identity : owner.label!==label)) return [];
    return data.works.filter(w=>Array.isArray(w.threads) && (w.comments===0 || w.commentsComplete) &&
      (platform==='wechat' || !w.plays || w.play3s!=null)).map(w=>({...w,checkedAt:time,checkedComments:w.comments,checkedPlays:w.plays}));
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
    if (owner && owner.owner===identity) {
      for (const {id,body} of db.prepare('SELECT id,body FROM works WHERE account=?').all(account)) old.set(id,JSON.parse(body));
    } else if (!owner && snapshot) {
      for (const row of previous(snapshot,platform,label,identity)) old.set(String(row.id),row);
    }
    for (const target of targets) {
      const w=target.work,prior=old.get(String(w.id)),rank=priority(w,prior,start),freshRate=w.play3s!=null;
      if (prior) {
        for (const k of ['checkedAt','checkedComments','checkedPlays']) w[k]=prior[k];
        if (w.comments!==0 && Array.isArray(prior.threads)) {
          w.threads=prior.threads;
          w.commentsComplete=prior.commentsComplete && prior.checkedComments===w.comments;
        }
        if (w.play3s==null && prior.play3s!=null) {
          w.play3s=prior.play3s;
          w.play3sSource=prior.play3sSource;
        }
      }
      if (w.comments===0) {w.threads=[];w.commentsComplete=true;}
      if (rank) queue.push({target,rank,freshRate});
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
    log('已读取 '+works.length+' 条作品 · 复用 '+(targets.length-queue.length)+' 条明细');
    let failures=0,consecutive=0,added=0;
    for (const [i,{target,freshRate}] of queue.entries()) {
      check();
      const w=target.work;
      const candidate={...w,threads:[],commentsComplete:w.comments===0};
      if (!freshRate && platform==='douyin') {candidate.play3s=null;delete candidate.play3sSource;}
      const step=(platform==='douyin'?'读取评论与留存 ':'读取视频号评论 ')+(i+1)+' / '+queue.length;
      log(step);
      let last=now();
      if (i && delay && (w.comments!==0 || (!freshRate && w.plays>0))) await new Promise(resolve=>setTimeout(resolve,delay));
      try {
        await read({...target,work:candidate},n=>{
          check();
          if (now()-last>=5000) {log(step+' · 本条已读 '+n+' 条评论');last=now();}
        });
      } catch (err) {
        if (!err.recoverable || ++consecutive>=3) throw err;
        failures++;
        w.commentsComplete=false;
        put(w);
        log('本条明细暂不可用，保留上次数据，下次补采');
        continue;
      }
      consecutive=0;
      const prior=old.get(String(w.id));
      if (prior && (Array.isArray(prior.threads) || prior.comments===0)) {
        const known=new Set((prior.threads||[]).map(c=>c.id));
        added+=candidate.threads.filter(c=>!c.mine && !known.has(c.id)).length;
      }
      Object.assign(w,candidate,{checkedAt:now(),checkedComments:w.comments,checkedPlays:w.plays});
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
    if (added) log('新增收到的评论 '+added+' 条');
    if (failures) log('待补采明细 '+failures+' 条');
  } finally {db.close();}
}
