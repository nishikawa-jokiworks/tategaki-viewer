'use strict';
/* www/ の3ファイルを、1ファイルの試作HTMLにまとめる */
const fs = require('fs');
const path = require('path');
const root = __dirname;
const html = fs.readFileSync(path.join(root, 'www/index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'www/reader.css'), 'utf8');
const js = fs.readFileSync(path.join(root, 'www/reader.js'), 'utf8');
const out = html
  .replace('<link rel="stylesheet" href="reader.css">', '<style>\n' + css + '\n</style>')
  .replace('<script src="reader.js"></script>', '<script>\n' + js + '\n</script>');
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
const dest = path.join(root, 'dist/tategaki-viewer.html');
fs.writeFileSync(dest, out);
console.log(dest, out.length, 'bytes');
