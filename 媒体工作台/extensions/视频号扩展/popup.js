/* popup：读取状态 + 触发采集 */
const $ = (s) => document.querySelector(s);
const send = (msg) => new Promise((resolve) => {
  chrome.runtime.sendMessage(msg, (resp) => { void chrome.runtime.lastError; resolve(resp); });
});

async function pingService() {
  try {
    const r = await fetch('http://127.0.0.1:8795/api/ping', { cache: 'no-store' });
    return r.ok;
  } catch { return false; }
}

async function render() {
  const svc = await pingService();
  const el = $('#svc');
  el.textContent = svc ? '已连接' : '未启动';
  el.className = svc ? 'ok' : 'err';

  const { status, auto } = (await send({ type: 'get-status' })) || {};
  $('#auto').checked = !!auto;
  if (status && status.account && status.account.finder) {
    $('#account').textContent = status.account.finder;
    $('#last').textContent = status.at ? new Date(status.at).toLocaleString('zh-CN', { hour12: false }) : '—';
    $('#result').textContent = status.ok === true ? `${status.works || 0} 条 · 已接收` : `${status.works || 0} 条 · 上报失败`;
    $('#result').className = status.ok === true ? 'ok' : 'err';
  } else {
    $('#account').textContent = '未识别';
    $('#last').textContent = '—';
    $('#result').textContent = '—';
  }
}

$('#collect').addEventListener('click', async () => {
  await send({ type: 'collect-now' });
  setTimeout(render, 2000);
});
$('#open').addEventListener('click', () => send({ type: 'open-channels' }));
$('#board').addEventListener('click', () => send({ type: 'open-board' }));
$('#auto').addEventListener('change', async (e) => {
  await send({ type: 'set-auto', value: e.target.checked });
});

render();
setInterval(render, 2000);
