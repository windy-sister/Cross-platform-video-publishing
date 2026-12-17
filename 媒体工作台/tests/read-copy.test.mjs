// 文案解析单测：BOM / GBK / 换行 / 旧格式 / 定时字段。离线运行：
//   runtime\node\node.exe tests\read-copy.test.mjs
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readCopy, parseCopyText, decodeCopyBuffer, parseSchedule } from '../read-copy.mjs';
import { normalizeCopy } from '../online-check.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'copy-test-'));
const mk = (name, bytes) => { const d = path.join(tmp, name); fs.mkdirSync(d); fs.writeFileSync(path.join(d, '发布文案.txt'), bytes); return d; };
const utf8 = (s) => Buffer.from(s, 'utf8');
const BOM = Buffer.from([0xef, 0xbb, 0xbf]);

// 1) 带 BOM + 标题行：标题不能混进正文（旧版会把“标题：xxx”一起发出去）
{
  const d = mk('bom', Buffer.concat([BOM, utf8('标题：充电桩为啥翻倍\n发布正文：\n第一段正文\n第二段 #充电桩 #新能源\n')]));
  const r = readCopy(d);
  assert.strictEqual(r.desc, '第一段正文\n第二段 #充电桩 #新能源');
  assert.ok(!r.desc.includes('标题'));
  assert.ok(!r.desc.includes('﻿'));
}

// 2) GBK 文件：自动按 GB18030 解码并给出警告，不发乱码
{
  // “发布正文：中文测试” 的 GBK 编码
  const gbk = Buffer.from('b7a2b2bcd5fdcec4a3bad6d0cec4b2e2cad4', 'hex');
  const d = mk('gbk', gbk);
  const r = readCopy(d);
  assert.strictEqual(r.desc, '中文测试');
  assert.ok(r.warnings.some((w) => w.includes('GB18030')));
}

// 3) 多行正文保留换行；与线上比对时 normalizeCopy 仍按空白归一，旧回执哈希不变
{
  const r = parseCopyText('发布正文：\n第一行\n第二行\n#话题');
  assert.strictEqual(r.desc, '第一行\n第二行\n#话题');
  assert.strictEqual(normalizeCopy(r.desc), '第一行 第二行 #话题');
}

// 4) 旧版无标签多行：首行当标题丢弃，但要给出警告
{
  const r = parseCopyText('充电桩写八毛为啥结账翻倍\n很多车主都遇到过这事\n#充电桩');
  assert.strictEqual(r.desc, '很多车主都遇到过这事\n#充电桩');
  assert.strictEqual(r.warnings.length, 1);
}

// 5) 单行无标签：整行就是正文
{
  const r = parseCopyText('只有一行正文 #话题');
  assert.strictEqual(r.desc, '只有一行正文 #话题');
  assert.strictEqual(r.warnings.length, 0);
}

// 6) 定时字段：不进入正文；正文里以“定时”开头的普通句子不受影响
{
  const r = parseCopyText('定时：2030-01-02 19:30\n发布正文：\n定时保养很重要 #用车');
  assert.strictEqual(r.schedule, '2030-01-02 19:30');
  assert.strictEqual(r.desc, '定时保养很重要 #用车');
  const s = parseSchedule('2030/1/2 9:05');
  assert.strictEqual(s.text, '2030-01-02 09:05');
  assert.throws(() => parseSchedule('明天晚上'));
  assert.throws(() => parseSchedule('2030-02-30 10:00'));
}

// 7) 评论区问题、封面标题不进入正文
{
  const r = parseCopyText('封面标题：大字\n发布正文：正文A\n评论区问题：你怎么看？');
  assert.strictEqual(r.desc, '正文A');
}

// 8) 真正无法识别的字节：报错而不是发出去
{
  assert.throws(() => decodeCopyBuffer(Buffer.from([0xff, 0xff, 0xff, 0x80])));
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log('read-copy tests: all passed');
