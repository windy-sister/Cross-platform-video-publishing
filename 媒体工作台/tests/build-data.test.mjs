// 看板数据构建单测：空工作区不报错；多天快照串成单条增长曲线；达标口径；北京时间。
//   runtime\node\node.exe tests\build-data.test.mjs
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, '..', 'workspace', '视频号复盘', 'build-data.mjs');

function makeWs() {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-test-'));
  fs.mkdirSync(path.join(ws, '视频号复盘'), { recursive: true });
  fs.mkdirSync(path.join(ws, '可视化看板'), { recursive: true });
  fs.copyFileSync(src, path.join(ws, '视频号复盘', 'build-data.mjs'));
  return ws;
}
function run(ws) {
  const r = spawnSync(process.execPath, [path.join(ws, '视频号复盘', 'build-data.mjs')], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  const js = fs.readFileSync(path.join(ws, '可视化看板', 'data.js'), 'utf8');
  const window = {};
  new Function('window', js)(window);
  return window.DATA;
}
const snap = (ws, acc, day, works, fans = 10) => {
  const d = path.join(ws, '.data', 'sph', acc, day);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'account.json'), JSON.stringify({ finder: acc, finderId: 'id-' + acc, fans, capturedAt: day + 'T10:00:00.000Z' }));
  fs.writeFileSync(path.join(d, 'data.json'), JSON.stringify({ account: { finder: acc, finderId: 'id-' + acc }, stats: { plays: works.reduce((s, w) => s + w.plays, 0) }, works }));
};

// 1) 空工作区（干净整合包）：不报错，输出 0 个账号
{
  const ws = makeWs();
  const data = run(ws);
  assert.strictEqual(data.accounts.length, 0);
  assert.strictEqual(data.meta.passLine, 100);
  fs.rmSync(ws, { recursive: true, force: true });
}

// 2) 两天快照 → 单条作品 series 有两个点；互动 = 喜欢+评论+转发+收藏；达标线 100
{
  const ws = makeWs();
  const w = (likes, plays) => ({ id: 'v1', desc: '测试作品', date: '2026-11-20 08:30', plays, likes, comments: 5, forwards: 3, favs: 2 });
  snap(ws, '测试号', '2026-11-20', [w(40, 1000)]);
  snap(ws, '测试号', '2026-11-21', [w(95, 3000), { id: 'v2', desc: '第二条', date: '2026-11-21 09:00', plays: 10, likes: 1, comments: 0, forwards: 0, favs: 0 }]);
  const data = run(ws);
  const a = data.accounts[0];
  const v1 = a.works.find((x) => x.id === 'v1');
  assert.strictEqual(v1.series.length, 2);
  assert.deepStrictEqual(v1.series.map((p) => p.date), ['2026-11-20', '2026-11-21']);
  assert.strictEqual(v1.likes, 95, '应以最新一天的数据为准');
  assert.strictEqual(v1.interactions, 105);
  assert.strictEqual(v1.passed, true);
  assert.strictEqual(a.passCount, 1);
  assert.strictEqual(data.meta.passCount, 1);
  fs.rmSync(ws, { recursive: true, force: true });
}

// 3) 达标线可配置
{
  const ws = makeWs();
  snap(ws, '号B', '2026-11-21', [{ id: 'x', desc: 'x', date: '2026-11-21 10:00', plays: 1, likes: 30, comments: 0, forwards: 0, favs: 0 }]);
  const r = spawnSync(process.execPath, [path.join(ws, '视频号复盘', 'build-data.mjs')], { encoding: 'utf8', env: { ...process.env, PASS_LINE: '20' } });
  assert.strictEqual(r.status, 0, r.stderr);
  const window = {};
  new Function('window', fs.readFileSync(path.join(ws, '可视化看板', 'data.js'), 'utf8'))(window);
  assert.strictEqual(window.DATA.accounts[0].passCount, 1);
  fs.rmSync(ws, { recursive: true, force: true });
}

console.log('build-data tests: all passed');
