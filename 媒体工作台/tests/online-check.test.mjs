import { findCopyAny, findPublished, normalizeCopy } from '../online-check.mjs';
import assert from 'node:assert';

const rows = (arr) => arr.map(([id, text, status]) => ({ id, text, status }));

// 1) 同文案出现在第 1 页（空白差异），应命中
{
  const page1 = { total: 30, rows: rows([['a', '智算集群跑分为什么要先统一试卷。 #算力', 1]]) };
  const reader = async () => page1;
  const hit = await findCopyAny(reader, '智算集群跑分为什么要先统一试卷。   #算力');
  assert.deepStrictEqual(hit, { id: 'a', status: 1 });
}

// 2) 未出现 → null
{
  const reader = async () => ({ total: 1, rows: rows([['a', '别的文案', 1]]) });
  assert.strictEqual(await findCopyAny(reader, '目标文案'), null);
}

// 3) 只在第 2 页出现，pages=1 查不到，pages=3 查到
{
  const reader = async (p) => p === 1
    ? { total: 25, rows: rows(Array.from({ length: 20 }, (_, i) => ['p1-' + i, '其它 ' + i, 1])) }
    : { total: 25, rows: rows([['p2-0', '定时中的文案', 2]]) };
  assert.strictEqual(await findCopyAny(reader, '定时中的文案', { pages: 1 }), null);
  assert.deepStrictEqual(await findCopyAny(reader, '定时中的文案', { pages: 3 }), { id: 'p2-0', status: 2 });
}

// 4) 状态非 1 也算“已提交”（定时/审核中），这是与 findPublished 的关键区别
{
  const reader = async () => ({ total: 1, rows: rows([['s1', '定时文案', 6]]) });
  assert.deepStrictEqual(await findCopyAny(reader, '定时文案'), { id: 's1', status: 6 });
  await assert.rejects(() => findPublished(reader, '定时文案'), /发表状态无法确认/);
}

// 5) normalizeCopy 与 findPublished 回归：已发表 → 返回 id，列表为空 → null
{
  const reader = async () => ({ total: 1, rows: rows([['x1', '文案 A', 1]]) });
  assert.strictEqual(await findPublished(reader, ' 文案  A '), 'x1');
  assert.strictEqual(await findPublished(async () => ({ total: 0, rows: [] }), '文案 A'), null);
}

// 6) 关键：fetchPostPage.toString() 序列化后在页面内执行，不得依赖模块作用域
{
  const { fetchPostPage } = await import('../online-check.mjs');
  const src = '(' + fetchPostPage.toString() + ')("acc",1)';
  new Function('return ' + src);
  assert.ok(!/require\(|import\s/.test(fetchPostPage.toString()), 'fetchPostPage 不应引用模块内其它符号');
}

console.log('ALL ONLINE-CHECK TESTS PASSED');
