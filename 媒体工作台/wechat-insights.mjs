import {commentRecord} from './video-insights.mjs';

const commentId=c=>String(c?.commentId||c?.comment_id||c?.id||'');
const asArray=x=>Array.isArray(x)?x:[];

export function appendWechatComments(work,list,who) {
  const found=new Map((work.threads||[]).map(c=>[c.id,c]));
  function append(c,parent='') {
    if (!c || typeof c!=='object') return;
    const user=c.contact||c.author||c.user||{};
    const username=c.username||user.username||user.finderUsername;
    const mine=c.isAuthor===true||c.isAuthor===1||c.isSelf===true||c.isSelf===1||
      (who.finderId && username===who.finderId);
    const text=c.content||c.commentContent||c.text||(c.imageList?.length?'[图片]':'');
    const row=commentRecord(commentId(c),c.commentNickname||c.nickname||user.nickname,text,
      c.commentCreatetime||c.createTime||c.commentTime,c.commentLikeCount??c.likeCount,mine,c.replyCommentId||parent);
    if (row) found.set(row.id,row);
    for (const child of asArray(c.levelTwoComment||c.replyCommentList||c.replyList||c.replies||c.subCommentList))
      append(child,commentId(c));
  }
  for (const comment of asArray(list)) append(comment);
  work.threads=[...found.values()];
  work.commentsComplete=work.threads.length>=work.comments;
}

// 仅请求后台的评论列表，避免进入互动页触发更新已读状态。
export async function fetchWechatCommentPage(body) {
  const response=await fetch('/micro/interaction/cgi-bin/mmfinderassistant-bin/comment/comment_list',{
    method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body),signal:AbortSignal.timeout(15000)
  });
  if (response.status>=500 || response.status===404) return {unavailable:true};
  if (!response.ok) throw Error('评论列表读取失败');
  return await response.json();
}

export async function collectWechatInsights(evalIn,posts,works,who,log=()=>{},progress=()=>{}) {
  const targets=[];
  for (const [i,post] of posts.entries()) {
    const work=works[i];
    appendWechatComments(work,post.commentList,who);
    if (post.exportId && work.comments>0 && !work.scheduled && !work.commentsComplete)
      targets.push({work,exportId:post.exportId});
  }
  for (const [index,{work,exportId}] of targets.entries()) {
    log('读取视频号评论 '+(index+1)+' / '+targets.length);
    let lastBuff='';
    const cursors=new Set();
    while (!cursors.has(lastBuff)) {
      cursors.add(lastBuff);
      const body={exportId,lastBuff,commentSelection:false,forMcn:false,timestamp:String(Date.now()),
        _log_finder_uin:'',_log_finder_id:who.finderId,rawKeyBuff:'',pluginSessionId:null,scene:7,reqScene:7};
      const result=await evalIn(null,'('+fetchWechatCommentPage.toString()+')('+JSON.stringify(body)+')');
      const json=result?.value;
      if (json?.unavailable) throw Object.assign(Error('评论明细暂不可用'),{recoverable:true});
      if (!json || Number(json.errCode||0)!==0 || !Array.isArray(json.data?.comment))
        throw Error('视频号评论数据未完整返回');
      const data=json.data;
      const before=work.threads.length;
      appendWechatComments(work,data.comment,who);
      progress(work.threads.length);
      if (!Number(data.downContinueFlag)) break;
      work.commentsComplete=false;
      if (!data.lastBuff || before===work.threads.length) break;
      lastBuff=data.lastBuff;
      await new Promise(resolve=>setTimeout(resolve,350));
    }
    if (index<targets.length-1) await new Promise(resolve=>setTimeout(resolve,450));
  }
}
