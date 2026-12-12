import { readFileSync, writeFileSync } from 'node:fs';
const read = (path) => readFileSync('dist/' + path, 'utf8');
const html = read('index.html')
  .replace(
    /<script[^>]+src="([^"]+)"[^>]*><\/script>/,
    (_, path) => '<script type="module">' + read(path).replace(/<\/script/gi, '<\\/script') + '</script>'
  )
  .replace(/<link[^>]+href="([^"]+\.css)"[^>]*>/, (_, path) => '<style>' + read(path) + '</style>');
if (!html.includes('<style>') || !html.includes('<script type="module">'))
  throw Error('Unexpected build assets');
writeFileSync('dist/Amphiber.html', html);
