// 平台接口以 0…1 表示比率，工作台显示和存储百分数。未提供的字段保持 null。
export function numeric(v) {
  if ((typeof v!=='number' && typeof v!=='string') || String(v).trim()==='') return null;
  const n=Number(v);
  return Number.isFinite(n) && n>=0 ? n : null;
}
export function percent(value) {
  const hasUnit=typeof value==='string' && value.trim().endsWith('%');
  const n=numeric(hasUnit?value.trim().slice(0,-1):value);
  if (n===null || n>(hasUnit?100:1)) return null;
  return Number((n*(hasUnit?1:100)).toFixed(6));
}
export function retention3(points) {
  const point=Array.isArray(points) && points.find(p=>p?.key==='00:03' || p?.second===3);
  return percent(point?.value ?? point?.rate);
}
export function localTime(stamp) {
  const n=numeric(stamp);
  if (!n || n>1e14) return '';
  return new Date((n>1e12?n:n*1000)+28800000).toISOString().slice(0,16).replace('T',' ');
}

export function douyinMetrics(m={}) {
  return {completion:percent(m.completion_rate),play3s:percent(m.completion_rate_3s??m.play_rate_3s),
    play5s:percent(m.completion_rate_5s),bounce2s:percent(m.bounce_rate_2s),avgTime:numeric(m.avg_view_second),
    followGain:numeric(m.subscribe_count)};
}

export function wechatMetrics(it) {
  return {completion:percent(it.fullPlayRate??it.finishRate),avgTime:numeric(it.avgPlayTimeSec??it.avgPlayTime),
    play3s:percent(it.play3sRate??it.play3SecRate??it.threeSecondPlayRate??it.threeSecPlayRate)??retention3(it.retention),
    fastFlip:percent(it.fastFlipRate??it.fast_flip_rate)};
}

export function commentRecord(id,author,text,stamp,likes,mine,replyTo='') {
  if (!id || typeof text!=='string' || !text.trim()) return null;
  return {id:String(id),author:String(author||'').slice(0,100),text:text.trim().slice(0,8000),
    date:localTime(stamp),likes:numeric(likes),mine:!!mine,replyTo:String(replyTo||'')};
}
