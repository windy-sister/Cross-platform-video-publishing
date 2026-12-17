import {existsSync, statSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const bundled = path.join(import.meta.dirname, 'runtime', 'ffmpeg', 'ffprobe.exe');
const containers = {
  '.mp4': 'mp4', '.m4v': 'mp4', '.mov': 'mov', '.mkv': 'matroska', '.webm': 'webm',
};

function fingerprint(file) {
  const stat = statSync(file, {bigint:true, throwIfNoEntry:false});
  if (!stat?.isFile()) throw new Error('找不到成片文件');
  if (!stat.size) throw new Error('成片文件为空');
  return [stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join('/');
}

// count_frames 会实际解码。即使退出码为 0，损坏的媒体仍可能在 stderr 报错。
export function checkVideo(file, probe = '', log = console.log) {
  const name = path.basename(file);
  const container = containers[path.extname(file).toLowerCase()];
  log('正在逐帧检查成片 · ' + name);
  const before = fingerprint(file);
  const verify = () => {
    if (fingerprint(file) !== before) throw new Error('成片在检查或上传期间发生变化，请等待导出完成再重试');
  };
  if (!container) throw new Error('不支持该成片格式');
  const result = spawnSync(probe || (existsSync(bundled) ? bundled : 'ffprobe'), [
    '-v','error','-protocol_whitelist','file','-count_frames','-show_entries',
    'stream=codec_type,codec_name,width,height,duration,nb_frames,nb_read_frames:stream_disposition=attached_pic:format=duration,format_name',
    '-of','json',path.resolve(file),
  ], {windowsHide:true, encoding:'utf8', timeout:600000});
  verify();
  if (result.error?.code === 'ETIMEDOUT') throw new Error('视频解码检查超时，请检查成片');
  if (result.error?.code === 'ENOENT') throw new Error('缺少 ffprobe，无法检查成片');
  if (result.error || result.status !== 0 || result.stderr.trim()) {
    const reason = result.stderr?.trim().split(/\r?\n/)[0] || result.error?.message || '无法读取视频';
    throw new Error('成片解码失败，文件可能损坏或尚未导出完成 · ' + reason.slice(0,180));
  }
  const {format, streams = []} = JSON.parse(result.stdout);
  if (!format?.format_name?.split(',').includes(container)) throw new Error('实际视频格式与文件扩展名不符');
  const video = streams.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic);
  if (!video?.codec_name || !(video.width > 0 && video.height > 0 && Number(video.nb_read_frames) > 0)) {
    throw new Error('没有可解码的视频画面');
  }
  const duration = Number(video.duration || format.duration);
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('视频时长无效');
  if (Number(video.nb_frames) > Number(video.nb_read_frames)) throw new Error('视频帧数不完整，请重新导出');
  const audio = streams.filter(s => s.codec_type === 'audio');
  if (audio.some(s => !(Number(s.nb_read_frames) > 0))) throw new Error('音轨无法解码');
  log('成片检查通过 · ' + video.width + '×' + video.height + ' · ' + duration.toFixed(2) + ' 秒 · ' +
      video.nb_read_frames + ' 帧 · ' + (audio.length ? '音轨正常' : '无音轨'));
  return verify;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    checkVideo(process.argv[2], process.argv[3]);
  } catch (error) {
    console.error('FAIL_REASON: 视频检查失败 · ' + error.message);
    process.exitCode = 30;
  }
}
