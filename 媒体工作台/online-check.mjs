// Runs in the signed-in assistant page, shared by publishing and commenting.
export async function readFinderIdentity() {
  if (location.origin !== 'https://channels.weixin.qq.com') return {};
  const response = await fetch('/cgi-bin/mmfinderassistant-bin/auth/auth_data', {
    method: 'POST', credentials: 'include', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({timestamp: String(Date.now()), _log_finder_uin: '', _log_finder_id: '',
      rawKeyBuff: '', pluginSessionId: null, scene: 7, reqScene: 7}),
    signal: AbortSignal.timeout(8000),
  });
  const data = await response.json();
  const who = data.data?.finderUser;
  return {errCode: data.errCode, finderId: who?.finderUsername || who?.username, finder: who?.nickname};
}

export async function fetchPostPage(account, page) {
  // Playwright passes one structured argument, CDP callers pass two.
  if (typeof account === 'object') ({ account, page } = account);
  const response = await fetch('/micro/content/cgi-bin/mmfinderassistant-bin/post/post_list', {
    method: 'POST', credentials: 'include', headers: {'Content-Type':'application/json'},
    signal: AbortSignal.timeout(12000),
    body: JSON.stringify({pageSize:20, currentPage:page, userpageType:11, stickyOrder:true,
      timestamp:String(Date.now()), _log_finder_uin:'', _log_finder_id:account, rawKeyBuff:'',
      pluginSessionId:null, scene:7, reqScene:7})
  });
  if (!response.ok) throw new Error('作品列表 HTTP ' + response.status);
  const j = await response.json();
  const d = j.data;
  const rows = d?.list ?? d?.post_list ?? d?.object_list ?? d?.objectList ?? d?.feeds ?? d?.posts;
  if (j.errCode !== 0 || !Array.isArray(rows)) throw new Error('无法读取作品列表');
  return {total:d.totalCount, rows:rows.map(it => {
    const desc = it.desc || it.objectDesc;
    return {id:String(it.exportId || it.objectId || it.object_id || it.id || ''),
      text:typeof desc === 'string' ? desc : desc?.description || desc?.plainText || '',
      status:it.status};
  })};
}

export const normalizeCopy = value => value.trim().replace(/\s+/gu,' ');

// 发表后用：只在最新几页里找同文案的作品，只要出现即视为已提交成功（发表前已核对过列表里没有）
export async function findCopyAny(readPage, text, options = {}) {
  const pages = Number(options.pages) > 0 ? Number(options.pages) : 1;
  const expected = normalizeCopy(text);
  for (let page = 1; page <= pages; page++) {
    const {rows} = await readPage(page);
    for (const item of rows) {
      if (normalizeCopy(item.text) === expected) return {id: item.id, status: item.status};
    }
    if (rows.length < 20) break;
  }
  return null;
}

export async function findPublished(readPage, text) {
  const expected = normalizeCopy(text);
  const seen = new Set();
  let uncertain = false;
  for (let page = 1; ; page++) {
    const {total, rows} = await readPage(page);
    for (const item of rows) {
      if (!item.id || seen.has(item.id)) throw new Error('作品分页不完整，请重新核对');
      seen.add(item.id);
      if (normalizeCopy(item.text) !== expected) continue;
      if (Number(item.status) === 1) return item.id;
      uncertain = true;
    }
    if (rows.length < 20 || (total != null && seen.size >= Number(total))) {
      if (total != null && seen.size !== Number(total)) throw new Error('作品数量不一致');
      break;
    }
  }
  if (uncertain) throw new Error('助手中有相同正文的作品，发表状态无法确认，请人工核对');
  return null;
}

