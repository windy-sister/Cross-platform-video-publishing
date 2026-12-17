import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

const bundled = path.join(import.meta.dirname, 'runtime', 'ffmpeg', 'ffprobe.exe');
export function checkCovers(dir, probe = '') {
  const files = fs.readdirSync(dir).filter(name => /\.(png|jpe?g)$/i.test(name));
  const result = {};
  for (const [key, re] of [
    ['34', /(?:封面|cover)_?(?:3[比x×：]4|1080x1440)$/i],
    ['43', /(?:封面|cover)_?(?:4[比x×：]3|1440x1080)$/i],
  ]) {
    const matches = files.filter(name => re.test(path.parse(name).name));
    const title = '封面_' + key[0] + '比' + key[1];
    if (!matches.length && key === '43') continue;
    if (!matches.length) throw new Error('缺少 ' + title + '.png/jpg · ' + dir);
    if (matches.length > 1) throw new Error(title + ' 有多个文件，请只保留一张');
    const file = path.join(dir, matches[0]);
    let info;
    try {
      const json = execFileSync(probe || (fs.existsSync(bundled) ? bundled : 'ffprobe'), [
        '-v','error','-select_streams','v:0','-show_entries','stream=width,height,codec_name:stream_side_data=rotation',
        '-of','json',file,
      ], {windowsHide:true, encoding:'utf8', timeout:10000, stdio:['ignore','pipe','pipe']});
      info = JSON.parse(json).streams[0];
    } catch {
      throw new Error('无法用 ffprobe 校验 ' + file);
    }
    if (!info?.width || !info.height || info.codec_name !== (/\.png$/i.test(file) ? 'png' : 'mjpeg')) {
      throw new Error(title + ' 图片损坏或格式不符');
    }
    let {width, height} = info;
    if (info.side_data_list?.some(d => Math.abs(d.rotation) % 180 === 90)) [width,height] = [height,width];
    if (width * Number(key[1]) !== height * Number(key[0])) {
      throw new Error(title + ' 实际尺寸 ' + width + '×' + height + '，需要 ' + key[0] + ':' + key[1]);
    }
    result['cover'+key] = file;
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const {cover43} = checkCovers(process.argv[2], process.argv[3]);
    console.log(cover43 ? '封面校验通过 · 3:4 和 4:3' : '竖封面校验通过 · 未提供横封面，已跳过');
  } catch (error) {
    console.error('FAIL_REASON: ' + error.message);
    process.exitCode = 30;
  }
}
