// Ghép thành một tệp HTML duy nhất: node build.js
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const src = (f) => fs.readFileSync(path.join(__dirname, 'src', f), 'utf8');
const script = ['engine.js', 'files.js', 'app.js'].map(src).join('\n'), style = src('style.css');
if (/<\/script/i.test(script)) throw new Error('Mã nguồn chứa thẻ đóng script');
const hash = (s) => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`;
const html = src('page.html').replace('__SCRIPT_HASH__', () => hash(script)).replace('__STYLE_HASH__', () => hash(style))
  .replace('__STYLE__', () => style).replace('__SCRIPT__', () => script);
fs.writeFileSync(path.join(__dirname, 'loc-du-lieu.html'), html);
console.log('loc-du-lieu.html', html.length, 'ký tự, SHA-256', crypto.createHash('sha256').update(html).digest('hex'));
