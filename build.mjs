/* 把 public/ 下的静态资源内联进 src/worker.js，产出 dist/worker.js */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(resolve(root, p), 'utf8');

let page = read('public/index.html');
const css = read('public/assets/auth.css');
const js = read('public/assets/auth.js');

page = page.replace(
  '<link rel="stylesheet" href="/assets/auth.css">',
  () => '<style>\n' + css + '\n</style>'
);
page = page.replace(
  '<script src="/assets/auth.js"></script>',
  () => '<script>\n' + js + '\n</script>'
);

if (page.includes('/assets/auth.css') || page.includes('/assets/auth.js')) {
  throw new Error('资源内联失败：index.html 中仍有外链');
}

const worker = read('src/worker.js').replace('__PAGE_HTML__', () => JSON.stringify(page));

mkdirSync(resolve(root, 'dist'), { recursive: true });
writeFileSync(resolve(root, 'dist/_worker.js'), worker);   /* Pages 高级模式入口 */
writeFileSync(resolve(root, 'dist/index.html'), page);      /* 静态兜底 */

console.log('dist/_worker.js  ' + (worker.length / 1024).toFixed(1) + ' KB  (page ' +
  (page.length / 1024).toFixed(1) + ' KB)');
