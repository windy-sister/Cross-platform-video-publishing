import {spawnSync} from 'node:child_process';
const [seconds, executable, ...args] = process.argv.slice(2);
const result = spawnSync(executable, args, {
  timeout: Number(seconds)*1000, stdio:'inherit', windowsHide:true
});
if (result.error?.code === 'ETIMEDOUT') {
  console.error('登录步骤超时：' + seconds + ' 秒');
  process.exit(124);
}
if (result.error) console.error(result.error.message);
process.exit(result.status ?? 1);
