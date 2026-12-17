import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {checkVideo} from '../check-video.mjs';

test('上传前拒绝缺失、空白、伪装和截断的视频', t => {
  const dir = mkdtempSync(path.join(tmpdir(),'video-check-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file = path.join(dir,'测试.mp4');
  const check = () => checkVideo(file,'',()=>{});
  assert.throws(check,/找不到成片/);
  writeFileSync(file,'');
  assert.throws(check,/文件为空/);
  writeFileSync(file,Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64'));
  assert.throws(check,/格式与文件扩展名不符|解码失败/);
  writeFileSync(file,Buffer.from('000000186674797069736f6d0000020069736f6d69736f32','hex'));
  assert.throws(check,/解码失败/);
});
