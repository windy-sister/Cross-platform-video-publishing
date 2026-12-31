// 只读作品管理页。以实际展示的卡片为准，只用同一页返回的作品统计补齐被缩写的数字。
import {assertCreatorReady, MANAGE_URL, readWorkResults} from './douyin_publish.mjs';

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

export async function collectDouyin(page,log=()=>{}) {
  const stats=new Map(), seen=new Map(), pending=new Set();
  const compact=s=>String(s||'').replace(/\s+/g,'');
  const byTitle=new Map();
  const listener=resp=>{
    if (new URL(resp.url()).origin!=='https://creator.douyin.com' || !['xhr','fetch'].includes(resp.request().resourceType())) return;
    const job=resp.json().then(json=>{
      const data=json?.data||json;
      const list=data?.aweme_list||data?.item_list||data?.list||data?.awemeList;
      if (!Array.isArray(list)) return;
      for (const row of list) {
        const item=row?.aweme_info||row;
        const id=String(item?.aweme_id||item?.item_id||item?.awemeId||'');
        if (!id || !item.statistics) continue;
        stats.set(id,item.statistics);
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
          const works=Array.from(seen.values(),item=>{
            const title=compact(item.desc);
            const uniqueId=counts.get(title)===1 && item.id===item.date+'|'+item.desc ? byTitle.get(title) : null;
            const s=stats.get(item.id)||stats.get(uniqueId)||{};
            const plays=number(s.play_count??item.plays);
            const status=item.status==='未知' && item.date && plays!==null?'已发布':item.status;
            return {...item,status,plays,likes:number(s.digg_count??item.likes),comments:number(s.comment_count??item.comments),
              forwards:number(s.share_count??item.forwards),favs:number(s.collect_count??item.favs)};
          });
          if (!works.some(w=>w.plays!==null)) throw Error('抖音未识别到播放数据，保留上次采集');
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
