// 只读作品管理页。以实际展示的卡片为准，只用同一页返回的作品统计补齐被缩写的数字。
import {assertCreatorReady, MANAGE_URL, readWorkResults} from './douyin_publish.mjs';
import {commentRecord,douyinMetrics,localTime,numeric,percent,retention3} from '../媒体工作台/video-insights.mjs';

function number(value) {
  const match=String(value??'').replace(/[,，\s]/g,'').match(/^(\d+(?:\.\d+)?)(万|亿|w)?\+?$/i);
  return match ? Math.round(Number(match[1])*(match[2]==='亿'?1e8:match[2]?1e4:1)) : null;
}

function readCards() {
  const selectors={plays:'播放|观看|play|view',likes:'点赞|获赞|like|digg',comments:'评论|comment',forwards:'分享|转发|share',favs:'收藏|collect|favorite'};
  return Array.from(document.querySelectorAll('[class*="manage-v2-list-"] article')).filter(el=>el.getClientRects().length).map(card=>{
    const title=card.querySelector('[class*="creator-work-card__title-"]');
    const desc=title?.innerText.trim();
    const text=card.innerText.replace(desc||'', '').trim();
    const stamp=text.match(/(20\d\d)[年/.-](\d{1,2})[月/.-](\d{1,2})日?(?:\s+(\d\d?:\d\d))?/);
    const date=stamp?[stamp[1],stamp[2].padStart(2,'0'),stamp[3].padStart(2,'0')].join('-')+(stamp[4]?' '+stamp[4].padStart(5,'0'):''):'';
    const link=card.querySelector('a[href*="video/"],a[href*="aweme_id="],a[href*="item_id="]')?.href;
    const id=card.dataset.awemeId||card.dataset.itemId||card.dataset.id||link?.match(/(?:video\/|aweme_id=|item_id=)(\d+)/)?.[1];
    const state=text.match(/未发布|定时发布|待发布|已定时|审核中|审核未通过|未通过|发布失败|已删除|草稿|已下架|已屏蔽/) ||
      text.match(/已发布|发布成功|仅自己可见/);
    const row={id,desc,date,status:state?.[0]||(/发布时间|发布于|发布成功|已公开|公开可见/.test(text)?'已发布':'未知')};
    row.completion=text.match(/完播率\s*([\d.]+%)/)?.[1];
    row.bounce2s=text.match(/2秒跳出率\s*([\d.]+%)/)?.[1];
    for (const [key,labels] of Object.entries(selectors)) {
      const pattern=new RegExp('(?:'+labels+')(?:量|数)?[：:\\s]*([\\d,.，]+[万亿w]?)','i');
      row[key]=text.match(pattern)?.[1];
      if (row[key]) continue;
      for (const el of card.querySelectorAll('[title],[aria-label],[data-e2e],svg,span,div')) {
        const attr=[el.getAttribute('title'),el.getAttribute('aria-label'),el.dataset.e2e,el.getAttribute('class'),el.querySelector('use')?.getAttribute('href')].join(' ');
        if (!new RegExp(labels,'i').test(attr)) continue;
        const value=attr.match(pattern)?.[1] || [el,el.parentElement].map(e=>e?.textContent.trim()).find(s=>/^[\d,.，]+[万亿w]?\+?$/.test(s));
        if (value) {row[key]=value; break;}
      }
    }
    return row;
  });
}

export async function collectDouyin(page,log=()=>{},deep=false) {
  const stats=new Map(), seen=new Map(), pending=new Set();
  const authors=new Map(),metrics=new Map(),dateIds=new Map();
  const compact=s=>String(s||'').replace(/\s+/g,'');
  const byTitle=new Map();
  const listener=resp=>{
    if (new URL(resp.url()).origin!=='https://creator.douyin.com' || !['xhr','fetch'].includes(resp.request().resourceType())) return;
    const job=resp.json().then(json=>{
      const data=json?.data||json;
      const list=data?.aweme_list||data?.item_list||data?.list||data?.awemeList;
      if (!Array.isArray(list)) return;
      if (Array.isArray(data.items)) for (const item of data.items) {
        if (item?.description && item.metrics)
          metrics.set(compact(item.description)+'|'+item.create_time,item.metrics);
      }
      for (const row of list) {
        const item=row?.aweme_info||row;
        const id=String(item?.aweme_id||item?.item_id||item?.awemeId||'');
        if (!id || !item.statistics) continue;
        const m=metrics.get(compact(item.desc)+'|'+item.create_time);
        stats.set(id,{...item.statistics,metrics:m});
        if (item.author?.uid) authors.set(id,String(item.author.uid));
        const minute=localTime(item.create_time);
        if (minute) dateIds.set(minute,dateIds.has(minute) && dateIds.get(minute)!==id?null:id);
        for (const name of [item.desc,item.item_title,item.title].map(compact).filter(Boolean)) {
          byTitle.set(name,byTitle.has(name) && byTitle.get(name)!==id ? null : id);
        }
      }
    }).catch(()=>{}).finally(()=>pending.delete(job));
    pending.add(job);
  };
  page.on('response',listener);
  try {
    await page.goto(MANAGE_URL,{waitUntil:'domcontentloaded',timeout:30000});
    let lastChange=Date.now(),emptySince=0;
    while (Date.now()-lastChange<24000) {
      await assertCreatorReady(page);
      if (page.url().split(/[?#]/)[0]!==MANAGE_URL) throw Error('请先登录抖音创作者中心');
      const view=await readWorkResults(page);
      if (view.state==='error') throw Error('抖音作品列表加载失败');
      if (view.state==='empty' && !seen.size) {
        emptySince ||= Date.now();
        if (Date.now()-emptySince>1500) return [];
      } else emptySince=0;
      if (['more','end'].includes(view.state)) {
        const cards=await page.evaluate(readCards);
        const before=seen.size;
        const keys=new Set();
        for (const card of cards) {
          const key=card.id || card.date+'|'+card.desc;
          if (!card.desc || keys.has(key)) throw Error('抖音作品标识不完整，保留上次数据');
          keys.add(key);
          seen.set(key,{...card,id:key});
        }
        if (seen.size>before) {lastChange=Date.now();log('已读取 '+seen.size+' 条作品');}
        if (view.state==='end' && cards.length && cards.length===view.titles.length) {
          await Promise.race([Promise.all([...pending]),page.waitForTimeout(2000)]);
          const counts=new Map();
          for (const card of seen.values()) {
            const name=compact(card.desc);
            counts.set(name,(counts.get(name)||0)+1);
          }
          const targets=[];
          const works=Array.from(seen.values(),item=>{
            const title=compact(item.desc);
            const uniqueId=counts.get(title)===1 && item.id===item.date+'|'+item.desc ? byTitle.get(title) : null;
            const minuteId=dateIds.get(item.date);
            const id=stats.has(item.id)?item.id:uniqueId || (minuteId && [...byTitle].some(([text,key])=>
              key===minuteId && title.length>=8 && text.startsWith(title.replace(/…$/,'')))?minuteId:null);
            const s=stats.get(id)||{},m=s.metrics||{};
            const plays=number(m.view_count??s.play_count??item.plays);
            const status=item.status==='未知' && item.date && plays!==null?'已发布':item.status;
            const rates=douyinMetrics(m);
            rates.completion??=percent(item.completion);
            rates.bounce2s??=percent(item.bounce2s);
            const work={...item,...rates,status,plays,likes:number(m.like_count??s.digg_count??item.likes),
              comments:number(m.comment_count??s.comment_count??item.comments),
              forwards:number(m.share_count??s.share_count??item.forwards),favs:number(m.favorite_count??s.collect_count??item.favs)};
            if (id && /^\d+$/.test(id) && /^(已发布|发布成功|仅自己可见)$/.test(status)) {
              work.id=id;
              targets.push({work,author:authors.get(id)});
            }
            return work;
          });
          if (!works.some(w=>w.plays!==null)) throw Error('抖音未识别到播放数据，保留上次采集');
          if (deep) {
            page.off('response',listener);
            for (const [i,target] of targets.entries()) {
              log('读取评论与留存 '+(i+1)+' / '+targets.length);
              await readDouyinDetails(page.context(),target);
            }
          }
          return works;
        }
        await page.locator('[class*="manage-v2-list-"] [class*="load-more-"]').last().scrollIntoViewIfNeeded({timeout:3000});
      }
      await page.waitForTimeout(650);
    }
    throw Error('抖音作品列表未加载完整，保留上次采集');
  } finally {
    page.off('response',listener);
  }
}

export async function readDouyinDetails(context,{work,author}) {
  const tab=await context.newPage(),threads=new Map(),pending=new Set();
  let hasMore=true,received=false,topCount=0,total=null,blocked=false;
  const accept=c=>{
    if (String(c?.aweme_id)!==work.id) return;
    const text=c.text||(c.image_list?.length?'[图片]':c.video_list?.length?'[视频]':c.decorated_emoji_info?'[表情]':'');
    const record=commentRecord(c.cid,c.user?.nickname,text,c.create_time,c.digg_count,
      author && String(c.user?.uid)===author,c.reply_to_reply_id && c.reply_to_reply_id!=='0'?c.reply_to_reply_id:c.reply_id);
    if (record) threads.set(record.id,record);
    for (const child of c.reply_comment||[]) accept(child);
  };
  const listen=resp=>{
    const url=new URL(resp.url());
    if (url.origin!=='https://creator.douyin.com') return;
    const curve=url.pathname.endsWith('/realtime/analysis/data_center');
    if (!curve && !/\/comment\/list\/(select|reply)\/?$/.test(url.pathname)) return;
    const job=resp.json().then(json=>{
      if (json.status_code) return;
      if (curve) {
        const value=retention3((json.data||json).analysis_trend?.current_item);
        if (value!==null) {work.play3s=value;work.play3sSource='retention';}
        return;
      }
      if (!Array.isArray(json.comments)) return;
      if (/\/select\/?$/.test(url.pathname)) {
        received=true;hasMore=Number(json.has_more)!==0;total=numeric(json.total);topCount+=json.comments.length;
      }
      for (const c of json.comments) accept(c);
    }).catch(()=>{}).finally(()=>pending.delete(job));
    pending.add(job);
  };
  tab.on('response',listen);
  const check=async()=>{
    await assertCreatorReady(tab);
    if (!new URL(tab.url()).pathname.endsWith('/'+work.id)) throw Error('作品详情不匹配');
  };
  try {
    await tab.goto('https://creator.douyin.com/creator-micro/work-management/work-detail/'+work.id+'?tabKey=commentManagement',
      {waitUntil:'domcontentloaded',timeout:25000});
    await check();
    const traffic=tab.getByText('流量分析',{exact:true}).first();
    await traffic.waitFor({timeout:12000});
    if (work.comments!==0) {
      if (!received && !await tab.locator('[class*="comment-total-bar-"]').count())
        await tab.getByText("评论管理",{exact:true}).first().click({timeout:3500});
      let idle=0;
      while (idle<5) {
        await check();
        const before=threads.size;
        const more=tab.locator('[class*="comment-item-"]').getByText(/^(?:查看|展开|查看更多|继续展开)\s*\d*\s*条?回复$/).filter({visible:true}).first();
        if (await more.count()) await more.click({timeout:2500});
        else if (received && !hasMore) break;
        else await tab.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
        await tab.waitForTimeout(650);
        await Promise.all([...pending]);
        idle=threads.size>before?0:idle+1;
      }
      work.commentsComplete=received && !hasMore && (total===null || topCount>=total) && threads.size>=work.comments;
    }
    if (work.play3s==null && work.plays>0) {
      await check();
      await traffic.click({timeout:3500});
      for (let i=0;i<14 && work.play3s==null;i++) await tab.waitForTimeout(400);
    }
    await check();
  } catch (err) {
    if (!tab.isClosed()) {
      try {await assertCreatorReady(tab);} catch (verification) {blocked=true;throw verification;}
    }
    if (/登录|验证|closed|disconnected/i.test(err.message)) {blocked=true;throw err;}
    work.detailIncomplete=true;
  } finally {
    tab.off('response',listen);
    await Promise.all([...pending]);
    work.threads=[...threads.values()];
    if (!blocked) await tab.close().catch(()=>{});
  }
}
