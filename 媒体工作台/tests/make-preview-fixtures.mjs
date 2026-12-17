// 生成“预览模式”测试用的素材批次（文案各种边界 + 封面各种比例）。
// 用法：
//   runtime\node\node.exe tests\make-preview-fixtures.mjs <输出目录> <竖屏mp4> <横屏mp4> [账号A] [账号B]
// 账号名请填本机微信能管理的测试视频号昵称（不填就用“测试号A/测试号B”，预览会提示不在已接入账号里）。
// 生成后在控制台选这个输出目录 → 识别账号 → 保持“预览模式”勾选 → 预览计划，对照 测试说明 里的期望结果。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const [out, portrait, landscape, accA = '测试号A', accB = '测试号B'] = process.argv.slice(2);
if (!out || !portrait || !landscape) {
  console.error('用法：node tests/make-preview-fixtures.mjs <输出目录> <竖屏mp4> <横屏mp4> [账号A] [账号B]');
  process.exit(2);
}
if (fs.existsSync(out) && fs.readdirSync(out).length) { console.error('输出目录必须为空：' + out); process.exit(2); }

// 生成纯色 PNG（不依赖第三方库）
function png(w, h) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const row = Buffer.alloc(1 + w * 3); for (let x = 0; x < w; x++) { row[1 + x * 3] = 30; row[2 + x * 3] = 160; row[3 + x * 3] = 90; }
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const P34 = png(1080, 1440), P43 = png(1440, 1080), PSQ = png(1000, 1000);
const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const u8 = (s) => Buffer.from(s.replace(/\n/g, '\r\n'), 'utf8');
const gbk = Buffer.from('b7a2b2bcd5fdcec4a3bad6d0cec4b2e2cad420233130', 'hex'); // “发布正文：中文测试 #10”

// 明天 20:00（定时用例）
const t = new Date(Date.now() + 86400000); const p2 = (x) => String(x).padStart(2, '0');
const tomorrow = `${t.getFullYear()}-${p2(t.getMonth() + 1)}-${p2(t.getDate())} 20:00`;

const cases = [
  // [账号, 目录名, 视频, 文案bytes, 封面们, 说明]
  [accA, '01_BOM带标题', portrait, Buffer.concat([BOM, u8('标题：这行不该发出去\n发布正文：\nBOM 用例正文 #测试')]), { '封面_3比4.png': P34 }, '正文只应是「BOM 用例正文 #测试」'],
  [accA, '02_GBK文案', portrait, gbk, { '封面_3比4.png': P34 }, '应提示 GB18030 转换，正文「中文测试 #10」'],
  [accA, '03_多行正文', portrait, u8('发布正文：\n第一行\n第二行\n#话题一 #话题二'), { '封面_3比4.png': P34 }, '预览按三行打印正文'],
  [accA, '04_旧格式丢首行', portrait, u8('这是旧格式标题\n这是正文 #旧格式'), { '封面_3比4.png': P34 }, '应出现 WARN：第一行当标题丢弃'],
  [accA, '05_定时字段', portrait, u8(`定时：${tomorrow}\n发布正文：\n定时用例 #定时`), { '封面_3比4.png': P34 }, '应打印「文案指定定时发表：' + tomorrow + '」'],
  [accB, '06_缺3比4封面', portrait, u8('发布正文：缺封面用例'), {}, '应 ERROR：缺少 封面_3比4，预览失败'],
  [accB, '07_横屏缺4比3', landscape, u8('发布正文：横屏缺 4:3 用例'), { '封面_3比4.png': P34 }, '仅上传竖封面，跳过横封面'],
  [accB, '08_封面比例不对', portrait, u8('发布正文：封面比例用例'), { '封面_3比4.png': PSQ }, '应 ERROR：封面_3比4 实际 1000x1000 不是 3:4'],
  [accB, '09_定时格式错', portrait, u8('定时：明天晚上\n发布正文：格式错用例'), { '封面_3比4.png': P34 }, '应文案预检失败（定时时间格式不对）——注意：这会让整个预览在计划阶段中止，单独测'],
];

const notes = [];
for (const [acc, dir, video, copy, covers, expect] of cases) {
  const d = path.join(out, acc, dir);
  fs.mkdirSync(d, { recursive: true });
  fs.copyFileSync(video, path.join(d, '成片.mp4'));
  fs.writeFileSync(path.join(d, '发布文案.txt'), copy);
  if (!dir.startsWith('07_')) covers['封面_4比3.png'] = P43;
  for (const [n, b] of Object.entries(covers)) fs.writeFileSync(path.join(d, n), b);
  notes.push(`${acc}\\${dir}：${expect}`);
}
// 09 会中止整个计划阶段，单独放到旁边目录
const bad = path.join(out, accB, '09_定时格式错');
const badOut = out.replace(/[\\/]+$/, '') + '_单独测定时格式错';
fs.mkdirSync(path.join(badOut, accB), { recursive: true });
fs.renameSync(bad, path.join(badOut, accB, '09_定时格式错'));
fs.writeFileSync(path.join(out, '期望结果.txt'), '﻿' + notes.join('\r\n') + '\r\n\r\n（09 用例已移到 ' + badOut + '，单独预览）\r\n');
console.log('已生成：' + out);
console.log('单独用例：' + badOut);
for (const n of notes) console.log('  ' + n);
