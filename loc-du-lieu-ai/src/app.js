(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const E = window.Engine, F = window.Files;
  let catalog = null, demo = false;      // null = chưa nạp
  let mapping = new E.Mapping();
  let doc = null, result = null, output = null, dirty = false;
  const log = [];

  const NAMES = { NGUOI: 'tên người', CCCD: 'số CCCD', CMND: 'số CMND', SDT: 'số điện thoại', EMAIL: 'email', NGAY_SINH: 'ngày sinh', DIA_CHI: 'địa chỉ', BIEN_SO: 'biển số xe', TAI_KHOAN: 'số tài khoản', MA_SO_THUE: 'mã số thuế', SO_BAO_HIEM: 'số bảo hiểm', SO_HIEU: 'số hiệu', HO_CHIEU: 'hộ chiếu', TOA_DO: 'toạ độ', DIA_CHI_IP: 'địa chỉ IP', DAY_SO: 'dãy số dài' };

  function say(text, bad) { const m = $('msg'); m.textContent = text; m.className = bad ? 'err' : ''; m.hidden = !text; }
  const guard = (fn) => async (...a) => { say(''); try { await fn(...a); } catch (e) { say(e.message || 'Có lỗi xảy ra.', true); } };
  const on = (id, fn) => $(id).addEventListener('click', guard(fn));
  function onFile(id, fn) {
    $(id).addEventListener('change', guard(async (ev) => { const f = ev.target.files[0]; if (!f) return; try { await fn(f); } finally { ev.target.value = ''; } }));
  }
  function download(name, text, type = 'text/plain') {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' })); a.download = name;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  const stamp = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };
  function showTab(name) {
    document.querySelectorAll('nav button').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === name));
    document.querySelectorAll('main > section').forEach((s) => { s.hidden = s.id !== name; });
    if (name === 'khoiphuc') drawMap();
    if (name === 'nhatky') drawLog();
  }
  document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => { say(''); showTab(b.dataset.tab); }));
  $('catState').addEventListener('click', () => showTab('danhmuc'));

  function askPassword(title, isNew) {
    return new Promise((done) => {
      const d = $('pw'); $('pwTitle').textContent = title; $('pw1').value = $('pw2').value = $('pwErr').textContent = ''; $('pw2Row').hidden = !isNew;
      const finish = (v) => { $('pw1').value = $('pw2').value = ''; d.onclose = null; d.close(); done(v); };
      const ok = () => {
        const v = $('pw1').value;
        if (isNew && v.length < 12) { $('pwErr').textContent = 'Mật khẩu cần ít nhất 12 ký tự.'; return; }
        if (isNew && v !== $('pw2').value) { $('pwErr').textContent = 'Hai lần nhập không giống nhau.'; return; }
        if (v) finish(v);
      };
      $('pwOk').onclick = ok; $('pwNo').onclick = () => finish(null); d.onclose = () => finish(null);
      d.querySelector('form').onsubmit = (e) => { e.preventDefault(); ok(); };
      d.onkeydown = (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); ok(); } };
      d.showModal();
    });
  }
  function table(id, heads, rows) {
    const t = $(id); t.replaceChildren();
    const h = el('tr'); heads.forEach((x) => h.append(el('th', x))); const th = el('thead'); th.append(h);
    const b = el('tbody'); rows.forEach((r) => { const tr = el('tr'); r.forEach((c) => { const td = el('td'); td.append(c); tr.append(td); }); b.append(tr); });
    t.append(th, b);
  }

  // ---------- Danh mục ----------
  const ACT = { CAM: 'Cấm', CHE: 'Che', BOQUA: 'Bỏ qua' };
  function setCatalog(rules, isDemo) { catalog = rules; demo = !!isDemo; drawCatalog(); if (doc) rescan(); }
  function drawCatalog() {
    const s = $('catState'), n = catalog ? catalog.length : 0;
    s.className = 'state ' + (!n ? 'none' : demo ? 'demo' : '');
    s.textContent = !n ? 'Chưa nạp danh mục' : demo ? 'Đang dùng danh mục mẫu' : `Danh mục: ${n} mục` + (dirty ? ' (chưa lưu)' : '');
    table('catTable', ['Hành động', 'Nội dung', 'Nhãn thay thế', 'Ghi chú', ''], (catalog || []).slice(0, 1000).map((r) => {
      const x = el('button', 'Xoá'); x.onclick = () => { dirty = true; setCatalog(catalog.filter((q) => q !== r), demo); };
      return [ACT[r.action], r.content, r.action === 'CHE' ? r.label : '', r.note, x];
    }));
    if (n > 1000) $('catTable').append(el('caption', `Đang hiện 1000 trong ${n} mục; tất cả vẫn được áp dụng.`));
  }
  function showErrors(list) {
    const b = $('catErrors'); b.replaceChildren(); if (!list.length) return;
    b.append(el('p', 'Chưa nhập danh mục. Hãy sửa các dòng sau rồi nhập lại:', 'err'));
    const ul = el('ul'); list.slice(0, 50).forEach((x) => ul.append(el('li', x))); if (list.length > 50) ul.append(el('li', `và ${list.length - 50} dòng khác`)); b.append(ul);
  }
  const DEMO = [
    ['Hành động', 'Nội dung', 'Nhãn thay thế', 'Ghi chú'],
    ['Cấm', 'kế hoạch Bông Sen', '', 'Ví dụ: tên kế hoạch không được đưa lên'],
    ['Cấm', 'sơ đồ bố trí + kho Hướng Dương', '', 'Ví dụ: chỉ cấm khi hai cụm từ nằm gần nhau'],
    ['Che', 'kho Hướng Dương', 'CO_SO', 'Ví dụ: tên cơ sở cần che'],
    ['Che', 'HS-####/BS*', 'MA_HO_SO', 'Ví dụ: # là một chữ số, * là phần chữ bất kỳ'],
    ['Bỏ qua', 'Trần Hưng Đạo', '', 'Ví dụ: tên đường, không phải người cần che'],
  ];
  on('demoCat', () => { if (catalog && !demo && dirty && !confirm('Danh mục hiện tại chưa lưu. Thay bằng danh mục mẫu?')) return; dirty = false; showErrors([]); setCatalog(E.parseCatalog(DEMO).rules, true); });
  on('template', () => download('mau-danh-muc.csv', '\uFEFF' + DEMO.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(';')).join('\r\n'), 'text/csv'));
  onFile('catImport', async (f) => {
    const { rules, errors } = E.parseCatalog(await F.readRows(f.name, await f.arrayBuffer()));
    showErrors(errors); if (errors.length) return;
    if (!rules.length) throw new Error('Tệp không có mục nào.');
    dirty = true; setCatalog(rules, false); say(`Đã nhập ${rules.length} mục. Hãy lưu danh mục có mật khẩu.`);
  });
  onFile('catFile', async (f) => {
    const s = await f.text(), pw = await askPassword('Mở danh mục'); if (!pw) return;
    const rules = await F.open('danh-muc', s, pw);
    dirty = false; showErrors([]); setCatalog(rules, false); say(`Đã mở danh mục ${rules.length} mục.`);
  });
  on('catSave', async () => {
    if (!catalog || !catalog.length) throw new Error('Chưa có danh mục để lưu.');
    const pw = await askPassword('Đặt mật khẩu cho danh mục', true); if (!pw) return;
    download(`danh-muc-${stamp()}.ldl`, await F.seal('danh-muc', catalog, pw)); dirty = false; drawCatalog(); say('Đã lưu. Quên mật khẩu thì không mở lại được.');
  });
  on('nAdd', () => {
    const r = E.makeRule($('nAct').value, $('nText').value.trim(), $('nLabel').value.trim(), $('nNote').value.trim());
    if (r.error) throw new Error('Chưa thêm: ' + r.error + '.');
    dirty = true; setCatalog([...(demo ? [] : catalog || []), r], false); $('nText').value = $('nNote').value = ''; $('nText').focus();
  });

  // ---------- Lọc ----------
  const SAMPLE = `BÁO CÁO NHANH (văn bản mẫu, mọi thông tin đều bịa)
Hồi 02 giờ 15 phút ngày 11/5/2026, đơn vị nhận tin báo cháy từ anh Phạm Văn Thử (SĐT 0912 345 678) tại số 12 đường Giả Định, phường Thử Nghiệm. Hồ sơ cơ sở: HS-1234/BS01.
Chủ cơ sở là bà Hoàng Thị Mẫu, sinh năm 1979, CCCD 001 179 000 000, trú tại thôn Thử, xã Giả. Xe biển số 29A-123.45 bị cháy xém.
Nguồn cháy cách kho Hướng Dương 40 m. Đám cháy được khống chế sau 45 phút. Bà Mẫu bị bỏng nhẹ.
Đề nghị: viết lại thành báo cáo ngắn gọn, nêu nguyên nhân và kiến nghị theo QCVN 06:2022/BXD.`;
  on('sample', () => { $('input').value = SAMPLE; });
  async function start(raw, warnings = [], legacy = false) {
    if (!raw.trim()) throw new Error('Chưa có văn bản để kiểm tra. Nếu là bản quét, phần mềm không đọc được.');
    doc = { raw, warnings, legacy, released: new Set(), manual: [] };
    $('enter').hidden = true; $('review').hidden = false; rescan(); record('Kiểm tra');
  }
  on('check', () => start($('input').value));
  const readInto = async (f) => {
    if (f.size > 40 * 1024 * 1024) throw new Error('Tệp lớn hơn 40 MB.');
    const r = await F.readFile(f.name, await f.arrayBuffer()); await start(r.text, r.warnings, r.legacy);
  };
  onFile('file', readInto);
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', guard(async (e) => { if (!e.dataTransfer.files[0]) return; e.preventDefault(); if ($('enter').hidden || $('loc').hidden) return; await readInto(e.dataTransfer.files[0]); }));

  function rescan() {
    const opts = { rules: catalog || [], released: doc.released, manual: doc.manual };
    result = E.scan(doc.raw, opts); output = null;
    if (doc.legacy) result.verdict = 'LOI_FONT';
    let fail = '';
    if (!['CAM', 'LOI_FONT'].includes(result.verdict)) { try { output = E.redact(result, mapping, opts); } catch (e) { fail = e.message; } }
    drawVerdict(fail); drawMarked(); drawOut();
  }
  function drawVerdict(fail) {
    const v = result.verdict, box = $('verdict'), why = $('why'); why.replaceChildren();
    box.className = fail ? 'CAM' : v;
    box.querySelector('h2').textContent = fail ? 'Không cho xuất' : {
      CAM: 'Không được đưa lên AI', LOI_FONT: 'Không đọc được phông chữ cũ', XEM: 'Cần xem lại trước khi đưa lên AI',
      CHE: `Đã che ${result.masks.length} chỗ`, TRONG: 'Chưa phát hiện nội dung cần che' }[v];
    const ul = el('ul'), add = (t) => ul.append(el('li', t));
    if (fail) add(fail);
    else if (v === 'CAM') {
      add('Văn bản có dấu chỉ độ mật hoặc nội dung bị cấm. Phần mềm không tạo bản đã lọc, vì che chữ không làm tài liệu hết mật.');
      const seen = new Set(result.blocks.map((b) => `${b.why}: “${result.text.slice(b.start, b.end).trim()}”`)); [...seen].slice(0, 8).forEach(add);
    } else if (v === 'LOI_FONT') add('Văn bản dùng phông TCVN3 (.VnTime) hoặc VNI nên không thể lọc chính xác. Hãy chuyển sang Unicode rồi thử lại.');
    else {
      const c = {}; result.masks.forEach((h) => { const n = NAMES[h.type] || 'mục ' + h.type; c[n] = (c[n] || 0) + 1; });
      if (result.masks.length) add('Đã che: ' + Object.entries(c).map(([n, x]) => `${x} ${n}`).join(', ') + '.');
      if (result.notices.length) add('Có nhắc tới: ' + [...new Set(result.notices.map((b) => `“${result.text.slice(b.start, b.end)}”`))].join(', ') + '.');
      if (v === 'TRONG') add('Kết quả này không có nghĩa là văn bản an toàn. Hãy tự đọc lại.');
      if (!catalog || !catalog.length) add('Chưa nạp danh mục nên chưa cho xuất. Mở thẻ Danh mục để nạp.');
    }
    doc.warnings.forEach(add); why.append(ul);
  }
  function drawMarked() {
    const { text } = result, box = $('marked'), spans = [];
    const put = (list, cls) => list.forEach((h) => spans.push({ ...h, cls: typeof cls === 'function' ? cls(h) : cls }));
    const order = result.verdict === 'CAM' ? [[result.blocks, 'ban']] : [[result.masks, (h) => (h.locked ? 'lock' : 'hit')], [result.kept, 'kept'], [result.notices, 'see']];
    order.forEach(([l, c]) => put(l, c));
    const taken = []; spans.forEach((s) => { if (!taken.some((t) => t.start < s.end && s.start < t.end)) taken.push(s); });
    taken.sort((a, b) => a.start - b.start);
    const frag = document.createDocumentFragment(); let pos = 0;
    for (const s of taken) {
      frag.append(text.slice(pos, s.start)); const m = el('mark', text.slice(s.start, s.end), s.cls); m.title = s.why;
      if (s.cls === 'hit' || s.cls === 'kept') {
        m.tabIndex = 0; m.setAttribute('role', 'button'); m.setAttribute('aria-pressed', s.cls === 'hit');
        const flip = () => { if (!getSelection().isCollapsed) return; doc.released.has(s.key) ? doc.released.delete(s.key) : doc.released.add(s.key); const y = box.scrollTop; rescan(); box.scrollTop = y; };
        m.onclick = flip; m.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } };
      }
      frag.append(m); pos = s.end;
    }
    frag.append(text.slice(pos)); box.replaceChildren(frag);
  }
  function drawOut() {
    const can = output !== null; $('edit').hidden = result.verdict === 'CAM';
    $('outPane').hidden = !can; $('maskSel').hidden = $('clickHint').hidden = !can;
    document.querySelector('.panes').classList.toggle('one', !can);
    $('out').textContent = output || ''; const a = $('ack'); a.replaceChildren(); if (!can) return;
    const asks = ['Bản gốc không đóng dấu mật, không thuộc loại chỉ lưu hành nội bộ, và tôi đã đọc lại bản này.'];
    if (result.notices.length) asks.push('Tôi đã xem các chỗ nhắc tới tài liệu mật, nội bộ và xác nhận được phép đưa lên.');
    if (doc.warnings.length) asks.push('Tôi đã tự xem hình ảnh và phần nhúng trong tệp gốc.');
    asks.forEach((t) => { const l = el('label'), c = el('input'); c.type = 'checkbox'; c.onchange = gate; l.append(c, el('span', t)); a.append(l); });
    gate();
  }
  function gate() {
    const ok = output !== null && catalog && catalog.length && [...$('ack').querySelectorAll('input')].every((c) => c.checked);
    $('copy').disabled = $('save').disabled = !ok; return ok;
  }
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); } catch {
      const x = el('textarea'); x.value = t; document.body.append(x); x.select(); const ok = document.execCommand('copy'); x.remove(); if (!ok) throw new Error('Trình duyệt không cho sao chép. Hãy dùng Lưu tệp .txt.');
    }
  }
  on('copy', async () => { if (!gate()) return; await copyText(output); record('Sao chép'); say('Đã sao chép bản đã lọc.'); });
  on('save', () => { if (!gate()) return; download(`da-loc-${stamp()}.txt`, output); record('Lưu tệp'); say('Đã lưu bản đã lọc.'); });
  on('maskSel', () => {
    const s = getSelection(); if (s.isCollapsed || !$('marked').contains(s.anchorNode) || !$('marked').contains(s.focusNode)) throw new Error('Hãy bôi đen đoạn cần che trong văn bản gốc trước.');
    const t = s.toString().trim(); if (!t) return; doc.manual.push(t); s.removeAllRanges(); const y = $('marked').scrollTop; rescan(); $('marked').scrollTop = y;
  });
  function leave(keep) { const raw = doc.raw; doc = result = output = null; $('marked').replaceChildren(); $('out').textContent = ''; $('why').replaceChildren(); $('input').value = keep ? raw : ''; $('enter').hidden = false; $('review').hidden = true; }
  on('edit', () => {
    if (doc.warnings.length || doc.legacy) throw new Error('Tệp này có phần không đọc được, hãy sửa trong Word/Excel rồi mở lại.');
    leave(true);
  });
  on('clear', () => leave(false));

  // ---------- Khôi phục ----------
  let back = '';
  on('restore', () => {
    if (!mapping.entries.length) throw new Error('Chưa có bảng đối chiếu. Hãy lọc văn bản trước hoặc mở bảng đã lưu.');
    const r = E.restore($('answer').value, mapping); back = r.text; $('restored').textContent = back; $('restored').hidden = $('copyBack').hidden = false;
    say(`Đã khôi phục ${r.count} chỗ.` + (r.unknown.length ? ` Không có trong bảng: ${r.unknown.join(', ')}.` : ''), r.unknown.length > 0);
  });
  on('copyBack', async () => { await copyText(back); say('Đã sao chép. Bản này chứa thông tin thật, không đưa lên AI.'); });
  function drawMap() { table('mapTable', ['Mã', 'Nội dung thật'], mapping.entries.map((e) => [e.tag, e.value])); }
  on('mapSave', async () => { if (!mapping.entries.length) throw new Error('Bảng đang trống.'); const pw = await askPassword('Đặt mật khẩu cho bảng đối chiếu', true); if (pw) download(`doi-chieu-${stamp()}.ldl`, await F.seal('doi-chieu', mapping.entries, pw)); });
  onFile('mapFile', async (f) => {
    const s = await f.text(), pw = await askPassword('Mở bảng đối chiếu'); if (!pw) return;
    const e = await F.open('doi-chieu', s, pw); if (mapping.entries.length && !confirm('Thay bảng đối chiếu hiện tại?')) return;
    mapping = new E.Mapping(e); if (doc) rescan(); drawMap();
  });
  on('mapClear', () => { if (!mapping.entries.length || !confirm('Xoá bảng đối chiếu? Các mã đã đưa lên AI sẽ không khôi phục được.')) return; mapping = new E.Mapping(); if (doc) rescan(); drawMap(); back = ''; $('restored').textContent = ''; $('restored').hidden = $('copyBack').hidden = true; });

  // ---------- Nhật ký ----------
  const V = { CAM: 'Cấm', LOI_FONT: 'Lỗi phông', XEM: 'Cần xem lại', CHE: 'Đã che', TRONG: 'Chưa phát hiện' };
  function record(act) { log.push([new Date().toLocaleString('vi-VN'), act, V[result.verdict], String(result.masks.length), String(result.kept.length), String(doc.manual.length), !catalog ? 'chưa nạp' : demo ? 'mẫu' : catalog.length + ' mục']); }
  const LH = ['Thời gian', 'Thao tác', 'Kết quả', 'Số chỗ che', 'Số chỗ người dùng bỏ che', 'Số đoạn tự che', 'Danh mục'];
  function drawLog() { table('logTable', LH, log); }
  on('logSave', () => download(`nhat-ky-${stamp()}.csv`, '\uFEFF' + [LH, ...log].map((r) => r.map((c) => `"${c}"`).join(';')).join('\r\n'), 'text/csv'));

  addEventListener('beforeunload', (e) => { if (dirty || mapping.entries.length) e.preventDefault(); });
  drawCatalog();
})();
