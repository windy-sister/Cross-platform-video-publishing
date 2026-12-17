// 本地静态预览服务：把看板目录挂到 http://127.0.0.1:<port>/
// 用法：node serve.mjs <目录> [端口]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.argv[2] || '.');
const PORT = Number(process.argv[3] || 8790);
const HOST = process.argv[4] || process.env.HOST || '127.0.0.1';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  try {
    let pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    if (pathname === '/' || pathname === '') pathname = '/index.html';
    const file = path.join(ROOT, pathname);
    const relative = path.relative(ROOT, file);
    if (relative.startsWith('..') || path.isAbsolute(relative)) { res.writeHead(403); res.end('forbidden'); return; }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('not found'); return; }
      res.writeHead(200, {
        'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store',
        'X-Media-Workspace': Buffer.from(ROOT).toString('base64'),
      });
      res.end(buf);
    });
  } catch (e) {
    res.writeHead(500);
    res.end('server error');
  }
});
server.listen(PORT, HOST, () => {
  console.log(`serving ${ROOT}`);
  console.log(`URL: http://127.0.0.1:${PORT}/`);
  if (HOST === '0.0.0.0') console.log(`LAN: http://<本机局域网IP>:${PORT}/`);
});

