// 后台：接收 content 采集结果 → POST 到本机接收服务 → 更新角标/状态；可选定时同步
const ENDPOINT = 'http://127.0.0.1:8795/api/ingest';
const BOARD_URL = 'http://127.0.0.1:8791/';
const CHANNELS_URL = 'https://channels.weixin.qq.com/platform/post/list';
const ALARM = 'sph-auto-sync';

chrome.runtime.onInstalled.addListener(() => { chrome.storage.local.get(['sph_auto']).then((s) => { if (s.sph_auto) ensureAlarm(); }).catch(() => {}); });
chrome.runtime.onStartup.addListener(() => { chrome.storage.local.get(['sph_auto']).then((s) => { if (s.sph_auto) ensureAlarm(); }).catch(() => {}); });

function ensureAlarm() { chrome.alarms.create(ALARM, { periodInMinutes: 60 }); }
function clearAlarm() { chrome.alarms.clear(ALARM); }

async function setStatus(patch) {
  const cur = (await chrome.storage.local.get(['sph_status'])).sph_status || {};
  const next = { ...cur, ...patch };
  await chrome.storage.local.set({ sph_status: next });
  return next;
}

async function handleIngest(payload) {
  const at = new Date().toISOString();
  await chrome.storage.local.set({ sph_last_payload: payload, sph_status: { at, account: payload.account, works: payload.stats && payload.stats.works, ok: false } });
  chrome.action.setBadgeText({ text: '…' });
  chrome.action.setBadgeBackgroundColor({ color: '#7c6cff' });
  try {
    const resp = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    await setStatus({ at, account: payload.account, works: payload.stats && payload.stats.works, ok: true, error: '' });
    chrome.action.setBadgeText({ text: String(payload.stats && payload.stats.works || '') });
    chrome.action.setBadgeBackgroundColor({ color: '#31d2a1' });
    return { ok: true };
  } catch (e) {
    await setStatus({ at, account: payload.account, works: payload.stats && payload.stats.works, ok: false, error: String(e && e.message || e) });
    chrome.action.setBadgeText({ text: '!' });
    chrome.action.setBadgeBackgroundColor({ color: '#ff6b8d' });
    return { ok: false, error: String(e && e.message || e) };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'ingest') { handleIngest(msg.payload).then(sendResponse); return true; }
  if (msg && msg.type === 'account') { setStatus({ account: msg.account }).then(() => sendResponse({ ok: true })); return true; }
  if (msg && msg.type === 'collect-now') { collectNow().then(sendResponse); return true; }
  if (msg && msg.type === 'get-status') {
    chrome.storage.local.get(['sph_status', 'sph_auto']).then((s) => sendResponse({ status: s.sph_status || null, auto: !!s.sph_auto })).catch(() => sendResponse({ status: null, auto: false }));
    return true;
  }
  if (msg && msg.type === 'set-auto') {
    chrome.storage.local.set({ sph_auto: !!msg.value }).then(() => {
      if (msg.value) ensureAlarm(); else clearAlarm();
      sendResponse({ ok: true, auto: !!msg.value });
    });
    return true;
  }
  if (msg && msg.type === 'open-board') { chrome.tabs.create({ url: BOARD_URL }); sendResponse({ ok: true }); return true; }
  if (msg && msg.type === 'open-channels') { chrome.tabs.create({ url: CHANNELS_URL }); sendResponse({ ok: true }); return true; }
  return false;
});

async function collectNow() {
  const tabs = await chrome.tabs.query({ url: 'https://channels.weixin.qq.com/*' });
  if (tabs.length) {
    try { await chrome.tabs.sendMessage(tabs[0].id, { type: 'collect-now' }); } catch {}
    try { await chrome.tabs.update(tabs[0].id, { active: true }); } catch {}
    return { ok: true, tab: tabs[0].id };
  }
  await chrome.tabs.create({ url: CHANNELS_URL });
  return { ok: true, opened: true };
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM) return;
  const s = await chrome.storage.local.get(['sph_auto']);
  if (!s.sph_auto) return;
  const tabs = await chrome.tabs.query({ url: 'https://channels.weixin.qq.com/*' });
  if (tabs.length) { try { await chrome.tabs.sendMessage(tabs[0].id, { type: 'collect-now' }); } catch {} return; }
  await chrome.tabs.create({ url: CHANNELS_URL, active: false });
});
