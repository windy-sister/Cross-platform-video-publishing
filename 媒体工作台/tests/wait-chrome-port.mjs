import {readFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';

// Chrome 启动后 Playwright 的管道可能先于本地调试端口就绪。
export async function waitChromePort(file) {
  const deadline=Date.now()+8000;
  do {
    try {
      const [port,endpoint]=(await readFile(file,'utf8')).split(/\r?\n/);
      if (/^\d+$/.test(port) && endpoint?.startsWith('/devtools/browser/')) return port;
    } catch (e) {
      if (e.code!=='ENOENT') throw e;
    }
    await sleep(100);
  } while (Date.now()<deadline);
  throw new Error('离线 Chrome 未写入调试端口');
}
