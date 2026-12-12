// Single-file build: inlines the JS bundle and CSS into one HTML that opens from disk
// (file://) without a server. Usage: node scripts/offline.mjs [buildDir]
import { readFileSync, writeFileSync } from 'node:fs';
const dir = (process.argv[2] || 'dist').replace(/\/$/, '');
const read = (path) => readFileSync(dir + '/' + path.replace(/^\.?\//, ''), 'utf8');
const html = read('index.html')
  .replace(
    /<script[^>]+src="([^"]+)"[^>]*><\/script>/,
    (_, path) => '<script type="module">' + read(path).replace(/<\/script/gi, '<\\/script') + '</script>'
  )
  .replace(/<link[^>]+href="([^"]+\.css)"[^>]*>/, (_, path) => '<style>' + read(path) + '</style>')
  .replace(/<link rel="manifest"[^>]*>\s*/, '');
if (!html.includes('<style>') || !html.includes('<script type="module">'))
  throw Error('Unexpected build assets');
writeFileSync(dir + '/Amphiber.html', html);
console.log(dir + '/Amphiber.html');
