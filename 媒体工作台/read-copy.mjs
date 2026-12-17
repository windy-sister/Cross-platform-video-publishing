import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

// 读取并解析 发布文案.txt / 发布信息.txt
// v2026.11.23 修复：
//  1) 去掉 UTF-8 BOM（以前带 BOM 时第一行“标题：xxx”会连标签一起被发出去）
//  2) 非 UTF-8（记事本 ANSI/GBK）自动按 GB18030 解码并给出警告；解不出来直接报错，不再发乱码
//  3) 正文保留换行（以前全部被压成一行）
//  4) 支持「定时：2026-11-24 19:30」字段，指定定时发表时间
//  5) 旧版无标签多行格式仍按“首行=标题”处理，但会返回 warnings，预览时提示
const BODY_LABELS = ['原文件发布文案', '发布文案及话题', '发布文案', '发布正文', '正文', '话题', '标签'];
const FIELDS = /^(正式标题|短标题|标题|封面标题|封面大字|原文件发布文案|发布文案及话题|发布文案|发布正文|正文|话题|标签|评论区问题|定时发表时间|定时发表|定时时间|定时)(?:\s*[：:]\s*(.*)|$)/;
const SCHED_LABELS = ['定时发表时间', '定时发表', '定时时间', '定时'];

export function decodeCopyBuffer(buf) {
  const warnings = [];
  let text;
  try {
    text = new TextDecoder('utf-8', {fatal: true}).decode(buf);
  } catch {
    try {
      text = new TextDecoder('gb18030', {fatal: true}).decode(buf);
      warnings.push('文案文件不是 UTF-8（疑似记事本 ANSI/GBK），已按 GB18030 自动转换；建议另存为 UTF-8');
    } catch {
      throw new Error('文案文件编码无法识别（既不是 UTF-8 也不是 GBK），请用记事本另存为 UTF-8');
    }
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (text.includes('�')) throw new Error('文案里有无法识别的字符（�），疑似编码错误，请另存为 UTF-8 后重试');
  return {text, warnings};
}

// 把“2026-11-24 19:30”/“2026/11/24 19:30”/“11-24 19:30”解析成本地时间（北京时间）
export function parseSchedule(value, now = new Date()) {
  const s = String(value || '').trim().replace(/[年月\/.]/g, '-').replace(/日/g, ' ').replace(/[：]/g, ':').replace(/\s+/g, ' ').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{2})$/);
  let y, mo, d, h, mi;
  if (m) { [, y, mo, d, h, mi] = m.map(Number); }
  else {
    m = s.match(/^(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{2})$/);
    if (!m) throw new Error('定时时间格式不对：「' + value + '」，请写成 2026-11-24 19:30');
    [, mo, d, h, mi] = m.map(Number);
    y = now.getFullYear();
  }
  const dt = new Date(y, mo - 1, d, h, mi, 0, 0);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d || h > 23 || mi > 59) {
    throw new Error('定时时间不是有效日期：「' + value + '」');
  }
  const pad = (x) => String(x).padStart(2, '0');
  return {date: dt, text: `${y}-${pad(mo)}-${pad(d)} ${pad(h)}:${pad(mi)}`};
}

export function parseCopyText(txt) {
  const warnings = [];
  const lines = txt.replace(/\r/g, '').split('\n').map((s) => s.trim()).filter(Boolean);
  const contents = [];
  let schedule = '';
  if (lines.some((line) => FIELDS.test(line))) {
    let include = true;
    for (const line of lines) {
      const match = line.match(FIELDS);
      if (!match) { if (include || line.startsWith('#')) contents.push(line); continue; }
      if (SCHED_LABELS.includes(match[1])) { schedule = (match[2] || '').trim(); include = false; continue; }
      include = BODY_LABELS.includes(match[1]);
      if (include && match[2]) contents.push(match[2]);
    }
  } else if (lines.length > 1) {
    warnings.push('文案没有「发布正文：」标签，按旧格式把第一行当标题丢弃：「' + lines[0].slice(0, 30) + '」。如果第一行也是正文，请在最前面加一行「发布正文：」');
    contents.push(...lines.slice(1));
  } else {
    contents.push(...lines);
  }
  const desc = contents.join('\n').trim();
  return {desc, schedule, warnings};
}

export function readCopy(DIR) {
  const copyFile = ['发布文案.txt', '发布信息.txt'].map((f) => path.join(DIR, f)).find((f) => fs.existsSync(f));
  if (!copyFile) throw new Error('目录里没有 发布文案.txt / 发布信息.txt');
  const {text, warnings: encWarnings} = decodeCopyBuffer(fs.readFileSync(copyFile));
  const parsed = parseCopyText(text);
  if (!parsed.desc) throw new Error(copyFile + '：缺少发布正文');
  let schedAt = null, schedText = '';
  if (parsed.schedule) {
    const s = parseSchedule(parsed.schedule);
    schedAt = s.date; schedText = s.text;
  }
  return {desc: parsed.desc, schedAt, schedText, warnings: [...encWarnings, ...parsed.warnings], file: copyFile};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const r = readCopy(process.argv[2]);
    for (const w of r.warnings) console.log('WARN 文案：' + w);
    if (r.schedText) {
      const diffMin = (r.schedAt.getTime() - Date.now()) / 60000;
      console.log('文案指定定时发表：' + r.schedText + (diffMin < 10 ? '（注意：距现在不足 10 分钟或已过去，平台可能不接受）' : ''));
    }
    console.log('发布正文（' + [...r.desc].length + ' 字）：');
    for (const line of r.desc.split('\n')) console.log('  | ' + line);
    console.log('发布文案预检通过');
  } catch (e) { console.error('文案预检失败：' + e.message); process.exitCode = 2; }
}
