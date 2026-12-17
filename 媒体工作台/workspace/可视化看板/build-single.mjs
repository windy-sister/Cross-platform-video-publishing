// 把看板的 CSS/JS/数据内联成单文件 HTML，方便直接发送/双击打开
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(DIR, 'styles.css'), 'utf8');
const data = fs.readFileSync(path.join(DIR, 'data.js'), 'utf8');
const app = fs.readFileSync(path.join(DIR, 'app.js'), 'utf8');

// 用函数做替换，避免替换串里的 $（例如 $$）被当作正则替换语法展开
let out = html
  .replace('<link rel="stylesheet" href="./styles.css">', () => `<style>\n${css}\n</style>`)
  .replace('<script src="./data.js"></script>', () => `<script>\n${data}\n</script>`)
  .replace('<script src="./app.js"></script>', () => `<script>\n${app}\n</script>`);

if (out.includes('./styles.css') || out.includes('./app.js') || out.includes('./data.js')) {
  console.error('inline failed: still has external refs');
  process.exit(1);
}
const file = path.join(DIR, '媒体工作台-单文件版.html');
fs.writeFileSync(file, out, 'utf8');
console.log('written:', file, (fs.statSync(file).size / 1024).toFixed(1) + ' KB');
