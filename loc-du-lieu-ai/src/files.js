/* Đọc .txt .csv .docx .xlsx ngay trên máy; mã hoá tệp danh mục. */
(function (root) {
  'use strict';
  const MAX = 60 * 1024 * 1024;

  async function unzip(buf) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf);
    let e = buf.byteLength - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('Tệp hỏng hoặc không đúng định dạng.');
    const files = new Map();
    let p = dv.getUint32(e + 16, true), total = 0;
    for (let i = dv.getUint16(e + 10, true); i > 0; i--) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Tệp hỏng.');
      const flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
      const nl = dv.getUint16(p + 28, true), off = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
      if (flags & 1) throw new Error('Tệp có mật khẩu, không đọc được.');
      files.set(name, async () => {
        const s = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
        const raw = u8.subarray(s, s + size);
        if (method === 0) return new TextDecoder().decode(raw);
        if (method !== 8) throw new Error('Kiểu nén không hỗ trợ.');
        const rd = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
        const dec = new TextDecoder(); let out = '';
        for (;;) {
          const { done, value } = await rd.read();
          if (done) return out + dec.decode();
          total += value.length;
          if (total > MAX) throw new Error('Tệp quá lớn sau khi giải nén.');
          out += dec.decode(value, { stream: true });
        }
      });
      p += 46 + nl + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
    }
    return files;
  }
  const ent = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|amp|quot|apos));/gi, (m, h, d, n) =>
    n ? { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[n.toLowerCase()] : String.fromCodePoint(h ? parseInt(h, 16) : +d));

  function wordXml(xml) {
    xml = xml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '');
    let out = '', depth = 0;
    const re = /<w:(?:t|delText)(?:\s[^>]*)?>([^<]*)<\/w:(?:t|delText)>|<a:t(?:\s[^>]*)?>([^<]*)<\/a:t>|<w:(tab|br|cr|noBreakHyphen)(?:\s[^>]*)?\/>|<(w:tc)[ >]|<(\/w:p|\/w:tc|\/w:tr|\/a:p)>/g;
    for (const m of xml.matchAll(re)) {
      if (m[1] !== undefined || m[2] !== undefined) out += ent(m[1] ?? m[2]);
      else if (m[3]) out += m[3] === 'noBreakHyphen' ? '-' : depth ? ' ' : m[3] === 'tab' ? '\t' : '\n';
      else if (m[4]) depth++;
      else if (m[5] === '/w:tc') { depth--; out = out.replace(/ +$/, '') + (depth ? ' ' : '\t'); }
      else if (m[5] === '/w:tr') out = depth ? out + ' ' : out.replace(/\t$/, '') + '\n';
      else out += depth ? ' ' : '\n';
    }
    return out.trim();
  }
  async function readDocx(z) {
    const names = [...z.keys()], warnings = [], parts = [];
    if (!z.has('word/document.xml')) throw new Error('Không tìm thấy nội dung Word trong tệp.');
    const take = async (re, title) => {
      for (const n of names.filter((x) => re.test(x)).sort()) {
        const t = wordXml(await z.get(n)());
        if (t) parts.push((title ? `(${title})\n` : '') + t);
      }
    };
    await take(/^word\/header\d*\.xml$/, 'Đầu trang');
    await take(/^word\/document\.xml$/);
    await take(/^word\/footer\d*\.xml$/, 'Chân trang');
    await take(/^word\/(?:footnotes|endnotes)\.xml$/, 'Chú thích');
    await take(/^word\/comments\.xml$/, 'Nhận xét');
    await take(/^word\/(?:diagrams\/data|charts\/chart)\d*\.xml$/, 'Sơ đồ, biểu đồ');
    media(names, warnings);
    const legacy = /w:(?:ascii|hAnsi)="(?:\.Vn|VNI-)/i.test(await z.get('word/document.xml')());
    return { text: parts.join('\n'), warnings, legacy };
  }
  function media(names, warnings) {
    const img = names.filter((n) => /\/media\//.test(n)).length;
    const obj = names.filter((n) => /\/embeddings\/|afchunk/i.test(n)).length;
    if (img) warnings.push(`Tệp có ${img} hình ảnh. Phần mềm không đọc được chữ hay dấu trong ảnh.`);
    if (obj) warnings.push(`Tệp có ${obj} đối tượng nhúng không đọc được.`);
  }
  async function readXlsx(z) {
    const names = [...z.keys()], warnings = [];
    const get = async (n) => (z.has(n) ? z.get(n)() : '');
    const texts = (x) => [...x.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => ent(m[1])).join('');
    const shared = [...(await get('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
    const styles = await get('xl/styles.xml');
    const custom = new Set([...styles.matchAll(/<numFmt [^>]*?numFmtId="(\d+)"[^>]*?formatCode="([^"]*)"/g)]
      .filter((m) => /[dy]/i.test(ent(m[2]).replace(/"[^"]*"|\[[^\]]*\]/g, ''))).map((m) => +m[1]));
    const xfs = [...((/<cellXfs[\s\S]*?<\/cellXfs>/.exec(styles) || [''])[0]).matchAll(/<xf [^>]*?numFmtId="(\d+)"/g)].map((m) => +m[1]);
    const isDate = (s) => (xfs[s] >= 14 && xfs[s] <= 17) || xfs[s] === 22 || custom.has(xfs[s]);
    const tables = [];
    for (const n of names.filter((x) => /^xl\/worksheets\/[^/]+\.xml$/.test(x)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) {
      const rows = [];
      for (const r of (await z.get(n)()).matchAll(/<row(?:\s[^>]*)?>([\s\S]*?)<\/row>/g)) {
        const row = [];
        for (const c of r[1].matchAll(/<c((?:\s[^>]*?)?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const at = (k) => (new RegExp(`\\s${k}="([^"]*)"`).exec(c[1]) || [])[1];
          const col = (at('r') || '').replace(/\d/g, '');
          const i = col ? [...col].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1 : row.length;
          const v = ent((/<v[^>]*>([^<]*)<\/v>/.exec(c[2] || '') || ['', ''])[1]), t = at('t') === 'n' ? undefined : at('t');
          let val = t === 's' ? shared[+v] ?? '' : t === 'inlineStr' ? texts(c[2] || '') : v;
          if (!t && v && isDate(+at('s'))) {
            const d = new Date(Math.round((+v - 25569) * 864e5));
            if (!isNaN(d)) val = `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
          }
          if (!t && /^\d(?:\.\d+)?E\+\d+$/i.test(val)) val = String(BigInt(Math.round(+val))); // số dài bị ghi dạng khoa học
          while (row.length < i) row.push('');
          row[i] = val.replace(/[\t\r\n]+/g, ' ');
        }
        rows.push(row);
      }
      if (rows.length) tables.push(rows);
    }
    const width = (rows) => Math.max(...rows.map((r) => r.length));
    const body = tables.map((rows) => { const w = width(rows); return rows.map((r) => [...r, ...Array(w - r.length).fill('')].join('\t')).join('\n'); });
    for (const n of names.filter((x) => /^xl\/(?:comments\d*|threadedComments\/[^/]+|drawings\/drawing\d+)\.xml$/.test(x))) {
      const x = await z.get(n)();
      const t = [...x.matchAll(/<(?:a:t|t|text)(?:\s[^>]*)?>([^<]+)</g)].map((m) => ent(m[1])).join(' ');
      if (t) body.push('(Nhận xét, hộp chữ)\n' + t);
    }
    // Tiêu đề in của trang tính cũng có thể mang dấu mật
    for (const n of names.filter((x) => /^xl\/worksheets\/[^/]+\.xml$/.test(x))) {
      const hf = [...(await z.get(n)()).matchAll(/<(?:odd|even|first)(?:Header|Footer)>([^<]*)</g)].map((m) => ent(m[1]).replace(/&(?:"[^"]*"|K[0-9A-F]{6}|\d+|[A-Z])/gi, '\n')).join('\n').trim();
      if (hf) body.push('(Đầu, chân trang in)\n' + hf);
    }
    const sheetNames = [...(await get('xl/workbook.xml')).matchAll(/<sheet [^>]*?name="([^"]*)"/g)].map((m) => ent(m[1]));
    media(names, warnings);
    return { text: [sheetNames.join('\n'), ...body].join('\n\n'), warnings, tables };
  }
  function decodeText(buf) {
    const b = new Uint8Array(buf);
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { throw new Error('Tệp chữ không phải bảng mã Unicode. Hãy lưu lại dạng UTF-8.'); }
  }
  async function readFile(name, buf) {
    const ext = (/\.([^.]+)$/.exec(name) || [])[1]?.toLowerCase();
    const b = new Uint8Array(buf);
    if (b[0] === 0xd0 && b[1] === 0xcf) throw new Error('Tệp Word/Excel đời cũ hoặc có mật khẩu. Hãy mở bằng Word/Excel rồi lưu lại dạng .docx hoặc .xlsx.');
    if (ext === 'docx') return readDocx(await unzip(buf));
    if (ext === 'xlsx') return readXlsx(await unzip(buf));
    if (ext === 'txt' || ext === 'csv') return { text: decodeText(buf), warnings: [] };
    throw new Error('Chưa hỗ trợ loại tệp này. Dùng .docx, .xlsx, .txt, .csv. Tệp PDF và ảnh quét phải chuyển sang chữ trước.');
  }
  function parseCsv(text) {
    text = text.replace(/^\uFEFF/, '');
    const first = text.split('\n')[0];
    const sep = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0];
    const rows = [[]]; let cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"' && !cur) q = true;
      else if (c === sep) { rows.at(-1).push(cur); cur = ''; }
      else if (c === '\n') { rows.at(-1).push(cur.replace(/\r$/, '')); cur = ''; rows.push([]); }
      else cur += c;
    }
    rows.at(-1).push(cur);
    return rows;
  }
  async function readRows(name, buf) {
    const f = await readFile(name, buf);
    if (f.tables) return f.tables[0] || [];
    if (/\.docx$/i.test(name)) throw new Error('Danh mục phải là tệp .xlsx hoặc .csv theo mẫu.');
    return parseCsv(f.text);
  }

  // ---------- Mã hoá bằng mật khẩu (PBKDF2 + AES-256-GCM) ----------
  const ITER = 600000;
  const b64 = (u) => { let s = ''; for (const x of u) s += String.fromCharCode(x); return btoa(s); };
  const un64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function keyFrom(pw, salt, iterations) {
    const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function seal(kind, obj, pw) {
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(pw, salt, ITER), new TextEncoder().encode(JSON.stringify({ kind, obj })));
    return JSON.stringify({ app: 'loc-du-lieu', v: 1, salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(data)) });
  }
  async function open(kind, str, pw) {
    let f; try { f = JSON.parse(str); } catch { /* báo lỗi bên dưới */ }
    if (f?.app !== 'loc-du-lieu' || f.v !== 1) throw new Error('Đây không phải tệp do phần mềm này tạo ra.');
    let res;
    try {
      res = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un64(f.iv) }, await keyFrom(pw, un64(f.salt), ITER), un64(f.data))));
    } catch { throw new Error('Sai mật khẩu hoặc tệp đã bị thay đổi.'); }
    if (res.kind !== kind) throw new Error('Tệp này không đúng loại cần mở.');
    return res.obj;
  }
  const api = { readFile, readRows, parseCsv, seal, open };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Files = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
