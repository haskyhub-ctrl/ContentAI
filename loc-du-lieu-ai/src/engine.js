/* Bộ lọc: nhận diện, phán quyết, thay thế. Không truy cập mạng, không lưu gì. */
(function (root) {
  'use strict';

  // ---------- Chuẩn hoá ----------
  const INVISIBLE = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;
  function clean(raw) {
    return raw.replace(INVISIBLE, '').normalize('NFKC')
      .replace(/\r\n?|\u2028|\u2029|\v|\f/g, '\n').replace(/\p{Zs}/gu, ' ').replace(/\u0000/g, '');
  }
  // Bỏ dấu, chữ thường, GIỮ NGUYÊN độ dài để vị trí trùng với văn bản gốc.
  const foldCache = new Map();
  function foldChar(c) {
    let f = foldCache.get(c);
    if (f === undefined) {
      const d = c === 'đ' || c === 'Đ' ? 'd' : c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
      f = d.length === c.length ? d : c;
      foldCache.set(c, f);
    }
    return f;
  }
  const fold = (s) => { let o = ''; for (let i = 0; i < s.length; i++) o += foldChar(s[i]); return o; };
  const hasMarks = (s) => /đ|\p{M}/iu.test(s.normalize('NFD'));
  // Khoá so sánh có dấu, coi "hoà" = "hòa".
  const accentKey = (s) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((w) => {
    const d = w.normalize('NFD').replace(/đ/g, 'd\u0335');
    return d.replace(/\p{M}/gu, '') + [...(d.match(/\p{M}/gu) || [])].sort().join('');
  }).join(' ');
  const keyOf = (s) => fold(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\\/-]/g, '\\$&');
  const L = '(?<![\\p{L}\\p{N}])', R = '(?![\\p{L}\\p{N}])';

  // Font cũ TCVN3 / VNI: chữ nhìn đúng trên giấy nhưng máy đọc ra ký tự khác, bộ lọc sẽ bỏ sót.
  function looksLegacyFont(raw) {
    const odd = (raw.match(/[ß®µ¸¬§¨©«¶¾¼½ÆÇËÎÏÑÖØÜÞäåæçëîïñö÷øûüþ]/g) || []).length;
    const letters = (raw.match(/\p{L}/gu) || []).length;
    return odd >= 3 && odd / Math.max(letters, 1) > 0.02;
  }

  // ---------- Danh mục ----------
  const ACTIONS = { cam: 'CAM', che: 'CHE', 'bo qua': 'BOQUA', boqua: 'BOQUA' };
  const SEP = '[\\s\\-–_.\\/]*';
  function termSource(term) {
    return keyParts(term).map((w) => w.split('').map((c) =>
      c === '#' ? '\\d' : c === '*' ? '[\\p{L}\\p{N}]*' : esc(c)).join('')).join(SEP);
  }
  const keyParts = (t) => fold(clean(t)).split(/[^\p{L}\p{N}#*]+/u).filter(Boolean);

  /** rows: [[hành động, nội dung, nhãn, ghi chú], ...] -> {rules, errors}. */
  function parseCatalog(rows) {
    const rules = [], errors = [];
    rows.forEach((r, i) => {
      const cell = (n) => clean(String(r[n] ?? '')).trim();
      if (!r.some((c) => String(c ?? '').trim())) return;
      if (/^hanh dong/.test(fold(cell(0)))) return;
      const res = makeRule(cell(0), cell(1), cell(2), cell(3));
      if (res.error) errors.push(`Dòng ${i + 1}: ${res.error}`); else rules.push(res);
    });
    return { rules, errors };
  }
  function makeRule(actionText, content, label, note) {
    const action = ACTIONS[keyOf(actionText)];
    if (!action) return { error: `cột Hành động phải là "Cấm", "Che" hoặc "Bỏ qua" (đang là "${actionText}")` };
    const parts = content.split(/\s\+\s/).map((s) => s.trim());
    for (const p of parts) {
      const solid = keyParts(p).join('');
      if (solid.replace(/[#*]/g, '').length < 2 && (solid.match(/#/g) || []).length < 3) {
        return { error: `nội dung "${p}" quá ngắn, sẽ khớp nhầm khắp nơi` };
      }
    }
    const lab = fold(label || 'NOI_DUNG').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'NOI_DUNG';
    if (/\d$/.test(lab)) return { error: `nhãn "${label}" không được kết thúc bằng chữ số` };
    const squash = (s) => fold(s).replace(/[^a-z0-9]/g, '');
    if (action === 'CHE' && parts.some((p) => squash(lab).includes(squash(p)))) {
      return { error: `nhãn "${label}" chứa chính nội dung cần che` };
    }
    return { action, content, label: lab, note: note || '' };
  }
  const compiled = new WeakMap();
  function compile(rule) {
    let c = compiled.get(rule);
    if (!c) {
      c = rule.content.split(/\s\+\s/).map((p) => {
        const words = keyParts(p);
        return {
          re: new RegExp(L + termSource(p) + R, 'gu'),
          probe: words.flatMap((w) => w.split(/[#*]+/)).sort((a, b) => b.length - a.length)[0] || '',
          strict: words.length === 1 && hasMarks(p) && !/[#*]/.test(p) ? accentKey(p) : null,
        };
      });
      compiled.set(rule, c);
    }
    return c;
  }
  function findTerm(t, folded, part) {
    if (part.probe && !folded.includes(part.probe)) return [];
    const out = [];
    for (const m of folded.matchAll(part.re)) {
      if (!m[0]) continue;
      const seg = t.slice(m.index, m.index + m[0].length);
      // Từ đơn có dấu ("mật") không được khớp với từ khác dấu ("mắt"), nhưng vẫn khớp khi gõ không dấu.
      if (part.strict && hasMarks(seg) && accentKey(seg) !== part.strict) continue;
      out.push([m.index, m.index + m[0].length]);
    }
    return out;
  }
  const NEAR = 400; // các vế "A + B" phải nằm gần nhau trong khoảng này
  function findRule(t, folded, rule) {
    const lists = compile(rule).map((p) => findTerm(t, folded, p));
    if (lists.some((l) => !l.length)) return [];
    if (lists.length === 1) return lists[0];
    const near = (a, l) => l.filter((b) => Math.max(a[0], b[0]) - Math.min(a[1], b[1]) <= NEAR);
    const seen = new Map();
    for (const a of lists[0]) {
      const groups = lists.slice(1).map((l) => near(a, l));
      if (groups.every((g) => g.length)) for (const h of [a, ...groups.flat()]) seen.set(h.join(), h);
    }
    return [...seen.values()];
  }

  // ---------- Dấu chỉ độ mật ----------
  function findSecretMarks(t) {
    const hits = [];
    const add = (s, e, level, why) => hits.push({ start: s, end: e, level, type: 'DO_MAT', why });
    const stamps = new Set(['mat', 'toi mat', 'tuyet mat']);
    const okAccent = new Set(['mật', 'tối mật', 'tuyệt mật'].map(accentKey));
    // Dòng hoặc ô chỉ có đúng chữ dấu mật
    for (const m of t.matchAll(/[^\n\t]+/g)) {
      const k = keyOf(m[0]);
      if (stamps.has(k) && (!hasMarks(m[0]) || okAccent.has(accentKey(m[0])))) add(m.index, m.index + m[0].length, 'CAM', 'Dấu chỉ độ mật');
    }
    const run = (re, level, why) => { for (const m of t.matchAll(re)) add(m.index, m.index + m[0].length, level, why); };
    run(new RegExp(L + '(?:TUYỆT|TỐI)\\s+MẬT' + R, 'gu'), 'CAM', 'Dấu chỉ độ mật');
    run(new RegExp(L + '(?:T\\s+U\\s+Y\\s+Ệ\\s+T\\s+|T\\s+Ố\\s+I\\s+)?M\\s+Ậ\\s+T' + R, 'gu'), 'CAM', 'Dấu chỉ độ mật');
    run(new RegExp('(?<!(?:BÍ|BẢO|ĐỘ|CƠ|THÂN|CÁO)\\s+)' + L + 'MẬT' + R + '(?!\\s+(?:KHẨU|MÃ|ĐỘ|THIẾT|ONG))', 'gu'), 'CAM', 'Dấu chỉ độ mật');
    run(/(?:độ|mức độ|mức)\s+mật\s*[:\-–]\s*(?:tuyệt\s+mật|tối\s+mật|mật)/giu, 'CAM', 'Ghi độ mật');
    const f = fold(t);
    const runF = (re, level, why) => { for (const m of f.matchAll(re)) add(m.index, m.index + m[0].length, level, why); };
    runF(/luu hanh noi bo|chi nguoi co ten moi duoc boc bi|tai lieu thu hoi|khong (?:duoc )?pho bien/g, 'CAM', 'Dấu hạn chế phổ biến');
    runF(/tai lieu (?:co do )?mat(?![\p{L}])|bi mat nha nuoc|dong dau mat(?![\p{L}])|tuyet mat(?![\p{L}])|toi mat(?![\p{L}])|do mat(?![\p{L}])|noi bo(?![\p{L}])/gu, 'XEM', 'Có nhắc tới tài liệu mật hoặc nội bộ');
    return hits.filter((h) => {
      if (h.level !== 'XEM') return true;
      const seg = t.slice(h.start, h.end);
      return !hasMarks(seg) || /mật|nội bộ/iu.test(seg); // loại "đỏ mắt", "tối mặt"
    });
  }

  // ---------- Dữ liệu cá nhân ----------
  const SURNAMES = 'Nguyễn Trần Lê Phạm Hoàng Huỳnh Phan Vũ Võ Đặng Bùi Đỗ Hồ Ngô Dương Lý Đinh Trịnh Đoàn Lương Mai Tô Trương Đào Hà Lâm Cao Tạ Châu Thái Tăng Phùng Quách Vương Triệu Nông Lò Vàng Giàng Thào Hứa Kiều Lưu Tống Chu Quan La Bạch Doãn Khổng Nghiêm Ninh Thạch Sơn Kim Danh Hoa Diệp Âu Mạc Tôn Từ Ma Sùng Hầu Lục Bế Vi Lường Cầm Điêu Quàng Tòng Hạ Đàm Văn Lại Đồng Cù Phí Lữ Viên Thân Giáp Mã Cung Thiều Trà Y'.split(' ');
  const SURNAME = new Set(SURNAMES.map((s) => accentKey(s)));
  const STRONG = new Set('Nguyễn Trần Lê Phạm Hoàng Huỳnh Phan Vũ Võ Đặng Bùi Đỗ Ngô Dương Đinh Trịnh Đoàn Trương Đào Phùng Vương Hồ Lý Lương'.split(' ').map(accentKey));
  const STRONG_ASCII = new Set('nguyen tran le pham hoang huynh phan vu vo dang bui do ngo duong dinh trinh doan truong dao phung vuong ho ly luong'.split(' '));
  const NOT_NAME = ('cao bang|cao dang|ha noi|ha nam|ha giang|ha tinh|ha long|ha dong|ha tang|thai binh|thai nguyen|thai lan|lam dong|ho chi minh|ho so|ninh binh|ninh thuan|son la|son tay|lao cai|' +
    'kim loai|hoa ky|hoa binh|chau a|chau au|chau doc|vu khi|vu trang|vu hoi|ba ria|van ban|van phong|van hoa|dong nai|dong thap|dong chi|quan ly|quan doi|quan su|la ma|luu y|luu tru|dao tao|' +
    'tu do|le phi|le hoi|phan cong|phan loai|do dac|dang ky|dang vien|duong bo|luong thuc|ly lich|ly do|vi pham|cung cap|kieu mau|vien kiem sat|vien khoa hoc|trinh do|doan the|doan cong tac|' +
    'cao toc|ma so|ma ho so|than nhan|dinh ky|dinh huong|vu viec|ngo quyen').split('|');
  const NAME_PREFIX = new RegExp(L + '(?:họ\\s*(?:,|và)?\\s*(?:chữ đệm\\s*(?:,|và)?\\s*)?tên(?:\\s*khai sinh)?|ông|bà|anh|chị|em|cháu|cô|chú|bác|đồng chí|đ\\/c|người khai|nạn nhân|bị can|bị cáo|bị hại|nghi phạm|đối tượng|nhân chứng|người làm chứng|chủ hộ|chủ cơ sở|người đại diện|đại diện|giám đốc|cán bộ|người báo tin|người lập|(?:đại|thượng|trung|thiếu)\\s*(?:tướng|tá|tá qncn|úy|uý)|(?:thượng|trung|hạ)\\s*sĩ|binh nhất|binh nhì)' + R + ' *(?:(?:là|tên là|tên)' + R + ')? *(?:[:\\-–]\\s*)?', 'giu');
  const NAME_WORDS = /(?:\p{Lu}[\p{Ll}’']*|\p{Lu}+)(?: (?:\p{Lu}[\p{Ll}’']*|\p{Lu}+)(?![\p{L}\p{N}])){0,4}(?![\p{L}\p{N}])/uy;
  const NOT_AFTER_TITLE = /^(?:Trưởng|Phó|Giám|Chỉ|Công|Phòng|Đội|Ban|Cục|Bộ|Sở|Ủy|Uỷ|Chủ|Cán|Quốc|Việt|Đảng|Thủ|Bí|Tổng|Kính|Cảnh|Rịa|CCCD|CMND|SĐT|TP|UBND)$/u;

  function findNames(t) {
    const spans = [];
    const isPlace = (s) => { const k = keyOf(s) + ' '; return NOT_NAME.some((n) => k.startsWith(n + ' ')); };
    for (const m of t.matchAll(NAME_PREFIX)) {
      let pos = m.index + m[0].length;
      const again = new RegExp(NAME_PREFIX.source, 'iuy'); again.lastIndex = pos; // "đồng chí Đại úy Nguyễn…"
      const m2 = again.exec(t); if (m2 && m2[0].trim()) pos = again.lastIndex;
      NAME_WORDS.lastIndex = pos;
      const n = NAME_WORDS.exec(t);
      // Tiêu đề in hoa ("CÁN BỘ CHIẾN SĨ") để cho luật họ người Việt bên dưới xét.
      const heading = n && m[0] === m[0].toUpperCase() && /\p{Lu}{2}/u.test(m[0]) && !m[0].includes(':') && n[0] === n[0].toUpperCase();
      if (n && !heading && !NOT_AFTER_TITLE.test(n[0].split(' ')[0]) && !isPlace(n[0])) spans.push([n.index, n.index + n[0].length]);
    }
    const RUN = /(?<![\p{L}\p{N}])\p{Lu}[\p{L}’']*(?: \p{Lu}[\p{L}’']*)+/gu;
    for (const m of t.matchAll(RUN)) {
      const words = m[0].split(' ');
      const caps = words.every((w) => w === w.toUpperCase());
      let off = 0;
      for (let i = 0; i < words.length - 1; i++) {
        const w = words[i], k = accentKey(w);
        const hit = caps ? STRONG.has(k) || STRONG_ASCII.has(k) : SURNAME.has(k) || STRONG_ASCII.has(k);
        const rest = words.slice(i, i + 5);
        // Dòng tiêu đề in hoa dài không phải tên người
        if (hit && !isPlace(rest.join(' ')) && !(caps && words.length > 6)) {
          spans.push([m.index + off, m.index + off + rest.join(' ').length]);
          break;
        }
        off += w.length + 1;
      }
    }
    return spans;
  }

  const FIELD_END = '(?=[;\\n\\t]|\\.(?:\\s|$)|,?\\s*(?:số điện thoại|điện thoại|sđt|đt[:\\s]|cccd|cmnd|căn cước|sinh ngày|sinh năm|email|nghề nghiệp|dân tộc|quốc tịch|số định danh)|$)';
  const ADDRESS_FIELD = new RegExp(L + '(?:(?:địa chỉ|nơi ở(?: hiện (?:nay|tại))?|chỗ ở(?: hiện (?:nay|tại))?|nơi cư trú|hộ khẩu(?: thường trú)?|hktt|nơi (?:đăng ký )?(?:thường|tạm) trú|quê quán|nơi sinh|nguyên quán)(?: *:\\s*| +(?=\\d|số ))|(?:thường trú|tạm trú|cư trú|trú|ngụ)(?:\\s+tại)?\\s*[:\\s]\\s*(?=(?:số|thôn|xóm|tổ|ấp|khu|phường|xã|thị|ngõ|đường|bản|căn)\\s|\\d|\\p{Lu}))([^\\n\\t;]{3,180}?)' + FIELD_END, 'giu');
  const STREET = /(?<![\p{L}\p{N}])(?:(?:[Ss]ố(?: nhà)?|SN) ?\d+[\p{L}\d\/\-]*,? ?(?:(?:ngõ|ngách|hẻm|kiệt) ?[\d\/]+[A-Z]?,? ?)*(?:đường|phố)?|(?:ngõ|ngách|hẻm|kiệt) \d[\d\/]*[A-Z]?,?|\d+[\p{L}\d\/]*,? (?:đường|phố)) ?(?<![\p{L}\d\/\-])\p{Lu}\p{L}*(?: (?:\p{Lu}\p{L}*|\d+))*(?:, ?(?:[Pp]hường|[Xx]ã|[Qq]uận|[Hh]uyện|[Tt]hị (?:xã|trấn)|[Tt]hành phố|[Tt]ỉnh|TP\.?|[Tt]ổ(?: dân phố)?|P\.|Q\.)? ?(?:\p{Lu}\p{L}*|\d+)(?: (?:\p{Lu}\p{L}*|\d+))*)*/gu;

  function classifyNumber(t, start, s) {
    const d = s.replace(/\D/g, '');
    const before = fold(t.slice(Math.max(0, start - 45), start)).split(/[\n;]/).pop();
    const after = fold(t.slice(start + s.length, start + s.length + 12));
    const ctx = (re) => re.test(before);
    if (ctx(/tai khoan|stk/)) return 'TAI_KHOAN';
    if (ctx(/thue|mst/)) return 'MA_SO_THUE';
    if (ctx(/bhxh|bhyt|bao hiem/)) return 'SO_BAO_HIEM';
    if (ctx(/cccd|can cuoc|dinh danh/)) return 'CCCD';
    if (ctx(/cmnd|chung minh/)) return 'CMND';
    if (/^\s*(?:dong|vnd|d(?![a-z])|usd)/.test(after) && /^[1-9]/.test(d)) return null;
    if (/^\s*\+?84/.test(s) && (d.length === 11 || d.length === 12)) return 'SDT';
    if (d.length === 12) return 'CCCD';
    if (d.length === 9) return 'CMND';
    if ((d.length === 10 || d.length === 11) && d[0] === '0') return 'SDT';
    return 'DAY_SO';
  }

  const DATE = '(?:\\d{1,2}\\s*[\\/.\\-]\\s*\\d{1,2}\\s*[\\/.\\-]\\s*\\d{2,4}|\\d{1,2}\\s+tháng\\s+\\d{1,2}(?:\\s*,)?\\s+năm\\s+\\d{4}|\\d{1,2}\\s*[\\/\\-]\\s*\\d{4}|(?:19|20)\\d{2})(?!\\d)';
  const COLUMN_HEADS = [
    [/^(?:ho (?:va |, )?(?:chu dem (?:va )?)?ten|ho ten|ten nguoi|nguoi dai dien|chu co so|chu ho|nguoi lien he).*/, 'NGUOI'],
    [/^(?:ngay sinh|nam sinh|ngay thang nam sinh|sinh ngay|sinh nam).*/, 'NGAY_SINH'],
    [/^(?:dia chi|noi o|cho o|que quan|ho khau|hktt|thuong tru|tam tru|noi cu tru|noi sinh).*/, 'DIA_CHI'],
    [/^(?:so )?(?:cccd|can cuoc|dinh danh|so dinh danh|cmnd|chung minh).*/, 'CCCD'],
    [/^(?:so )?(?:dien thoai|sdt|dt|di dong).*/, 'SDT'],
    [/^(?:so )?(?:tai khoan|stk).*/, 'TAI_KHOAN'],
    [/^(?:bien so|bien kiem soat|bks).*/, 'BIEN_SO'],
    [/^so hieu(?: cand)?$/, 'SO_HIEU'],
  ];
  function findColumns(t, add) {
    let cols = null, pos = 0;
    for (const line of t.split('\n')) {
      const cells = line.split('\t');
      if (cells.length < 2) { if (line.trim()) cols = null; } else {
        const heads = cells.map((c) => {
          const k = keyOf(c);
          return k.length <= 45 ? (COLUMN_HEADS.find(([re]) => re.test(k)) || [])[1] : undefined;
        });
        if (heads.filter(Boolean).length >= 2 || (!cols && heads.some(Boolean) && cells.length > 2)) cols = heads;
        else if (cells.length === 2 && heads[0] && !heads[1]) { // biểu mẫu: ô nhãn | ô giá trị
          const v = cells[1].trim(), s = pos + cells[0].length + 1 + cells[1].indexOf(v);
          if (v) add(s, s + v.length, heads[0], 'Ô trong biểu mẫu');
        } else if (cols) {
          let p = pos;
          cells.forEach((c, i) => {
            const v = c.trim();
            if (cols[i] && v.length > 1) { const s = p + c.indexOf(v); add(s, s + v.length, cols[i], 'Cột trong bảng'); }
            p += c.length + 1;
          });
        }
      }
      pos += line.length + 1;
    }
  }

  function findPersonal(t) {
    const hits = [];
    const add = (start, end, type, why) => hits.push({ start, end, level: 'CHE', type, why });
    const group = (re, type, why) => { // che nhóm bắt được cuối cùng
      for (const m of t.matchAll(re)) {
        const v = m[1].trimEnd(), s = m.index + m[0].lastIndexOf(m[1]);
        if (v) add(s, s + v.length, type, why);
      }
    };
    const all = (re, type, why) => { for (const m of t.matchAll(re)) add(m.index, m.index + m[0].length, type, why); };

    all(/[\p{L}\p{N}._%+\-]+@[\p{L}\p{N}\-]+(?:\.[\p{L}\p{N}\-]+)+/gu, 'EMAIL', 'Thư điện tử');
    all(/(?<![\d.])\d{1,3}[.,]\d{4,}°?\s*[NnBb]?\s*[,;\s]\s*\d{1,3}[.,]\d{4,}°?\s*[EeĐđ]?(?!\d)/gu, 'TOA_DO', 'Toạ độ');
    all(/\d{1,3}\s*°\s*\d{1,2}\s*['’′]\s*(?:\d{1,2}(?:[.,]\d+)?\s*(?:["”″]|''))?\s*[NSEWBĐ]?/gu, 'TOA_DO', 'Toạ độ');
    all(/(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/g, 'DIA_CHI_IP', 'Địa chỉ IP');
    for (const m of t.matchAll(/(?<![\p{L}\d])(?:\(?\+?84\)?|\(?0\d{0,3}\)?|\d)(?:[ .\-]{0,3}\d){8,}(?![\d])/gu)) {
      const type = classifyNumber(t, m.index, m[0]);
      if (type) add(m.index, m.index + m[0].length, type, 'Dãy số định danh');
    }
    group(new RegExp(L + '(?:stk|số tài khoản|tài khoản(?: số)?)\\s*[:\\-]?\\s*(\\d[\\d .\\-]{4,}\\d)', 'giu'), 'TAI_KHOAN', 'Số tài khoản');
    group(new RegExp(L + '(?:số hiệu(?: cand| công an nhân dân)?)\\s*[:\\-]?\\s*(\\d{3}[\\-. ]?\\d{3})' + R, 'giu'), 'SO_HIEU', 'Số hiệu');
    group(new RegExp(L + '(?:sinh ngày|ngày sinh|ngày,? tháng,? năm sinh|sinh năm|năm sinh|sinh|sn|ns)\\s*[:.\\-]?\\s*(?:ngày\\s+)?(' + DATE + ')', 'giu'), 'NGAY_SINH', 'Ngày sinh');
    all(/(?<![\p{L}\p{N}])\d{2}-?[A-ZĐ]{1,2}\d?[ \-–.]{0,3}(?:\d{3}\.?\d{2}|\d{4})(?![\p{L}\p{N}])/gu, 'BIEN_SO', 'Biển số xe');
    all(/(?<![\p{L}\p{N}])[A-Z]\d{7,8}(?![\p{L}\p{N}])/gu, 'HO_CHIEU', 'Số hộ chiếu');
    group(ADDRESS_FIELD, 'DIA_CHI', 'Địa chỉ');
    all(STREET, 'DIA_CHI', 'Địa chỉ');
    findColumns(t, add);

    const names = findNames(t);
    names.forEach(([s, e]) => add(s, e, 'NGUOI', 'Tên người'));
    // Tên đầy đủ đã nhận ra ở một chỗ thì che mọi chỗ khác, kể cả viết hoa hoặc không dấu.
    const folded = fold(t);
    for (const k of new Set(names.map(([s, e]) => keyOf(t.slice(s, e))).filter((k) => k.includes(' ')))) {
      for (const m of folded.matchAll(new RegExp(L + k.split(' ').map(esc).join('\\s+') + R, 'gu'))) add(m.index, m.index + m[0].length, 'NGUOI', 'Tên người');
    }
    return hits;
  }

  // ---------- Phán quyết ----------
  const RANK = { CAM: 3, CHE: 2, XEM: 1 };
  /** opts: rules, manual: [chuỗi người dùng tự che], released: Set khoá người dùng cho phép giữ nguyên */
  function scan(raw, opts = {}) {
    const text = clean(raw), folded = fold(text);
    const rules = opts.rules || [], released = opts.released || new Set();
    const allow = [], hits = [];
    for (const r of rules) {
      const found = findRule(text, folded, r);
      if (r.action === 'BOQUA') allow.push(...found);
      else for (const [start, end] of found) {
        hits.push({ start, end, level: r.action, type: r.label, why: 'Danh mục' + (r.note ? ': ' + r.note : ''), locked: true });
      }
    }
    // "Bỏ qua" chỉ áp dụng cho phần máy tự đoán, không gỡ được dấu mật hay danh mục.
    const allowed = (h) => allow.some(([s, e]) => s <= h.start && h.end <= e);
    for (const h of findPersonal(text)) if (!allowed(h)) hits.push(h);
    for (const h of findSecretMarks(text)) hits.push({ ...h, locked: true });
    for (const phrase of opts.manual || []) {
      const words = clean(phrase).trim().split(/\s+/).filter(Boolean);
      if (words.length) for (const m of text.matchAll(new RegExp(words.map(esc).join('\\s+'), 'giu'))) hits.push({ start: m.index, end: m.index + m[0].length, level: 'CHE', type: 'NOI_DUNG', why: 'Tự chọn che', locked: true, manual: true });
    }
    const notices = hits.filter((h) => h.level === 'XEM');
    const blocks = hits.filter((h) => h.level === 'CAM');
    const masks = [];
    // Các phần chồng nhau được gộp khi hiển thị, nên bỏ che cả phần nằm trong đoạn đã chọn.
    const freed = [...released].map((k) => ` ${k.slice(k.indexOf('|') + 1)} `);
    const isReleased = (s) => { const k = keyOf(s); return !!k && freed.some((f) => f.includes(` ${k} `)); };
    for (const h of hits.filter((x) => x.level === 'CHE' && x.end > x.start)) {
      h.key = h.type + '|' + keyOf(text.slice(h.start, h.end));
      h.released = !h.locked && isReleased(text.slice(h.start, h.end));
      masks.push(h);
    }
    const merge = (list) => {
      const out = [];
      for (const h of [...list].sort((a, b) => a.start - b.start || b.end - a.end)) {
        const p = out[out.length - 1];
        if (p && h.start < p.end) {
          const better = (h.locked && !p.locked) || (h.locked === p.locked && h.end - h.start > p.end - p.start);
          const end = Math.max(p.end, h.end), start = p.start;
          if (better) Object.assign(p, h);
          p.start = start; p.end = end;
        } else out.push({ ...h });
      }
      out.forEach((h) => { h.key = h.type + '|' + keyOf(text.slice(h.start, h.end)); });
      return out;
    };
    const active = merge(masks.filter((h) => !h.released));
    const kept = merge(masks.filter((h) => h.released)).filter((h) => !active.some((a) => a.start < h.end && h.start < a.end));
    const legacy = looksLegacyFont(raw);
    const verdict = legacy ? 'LOI_FONT' : blocks.length ? 'CAM' : notices.length ? 'XEM' : active.length ? 'CHE' : 'TRONG';
    return { text, verdict, blocks, notices, masks: active, kept };
  }

  // ---------- Thay thế & khôi phục ----------
  class Mapping {
    constructor(entries) { this.entries = entries || []; } // {tag, type, key, value}
    tagFor(type, value, text) {
      const key = keyOf(value) || value;
      let e = this.entries.find((x) => x.type === type && x.key === key);
      if (!e && type === 'NGUOI' && !key.includes(' ')) { // "ông Bình" -> cùng mã với "Nguyễn Văn Bình"
        const full = this.entries.filter((x) => x.type === type && x.key.endsWith(' ' + key));
        if (full.length === 1) e = full[0];
      }
      if (!e) {
        let n = 1;
        const used = (g) => this.entries.some((x) => x.tag === g) || text.includes(g);
        while (used(`[${type}_${n}]`)) n++;
        e = { tag: `[${type}_${n}]`, type, key, value };
        this.entries.push(e);
      }
      return e.tag;
    }
  }
  function redact(result, mapping, opts = {}) {
    if (result.verdict === 'CAM' || result.verdict === 'LOI_FONT') throw new Error('Văn bản bị cấm, không tạo bản đã lọc.');
    const { text, masks } = result;
    // Cấp mã cho tên đầy đủ trước để tên gọi tắt đi theo.
    [...masks].sort((a, b) => (b.key.split(' ').length > 1) - (a.key.split(' ').length > 1) || a.start - b.start)
      .forEach((h) => { h.tag = mapping.tagFor(h.type, text.slice(h.start, h.end), text); });
    let out = '', pos = 0;
    for (const h of masks) { out += text.slice(pos, h.start) + h.tag; pos = h.end; }
    out += text.slice(pos);
    // Quét lại bản xuất: còn sót mục khoá thì dừng.
    const bare = out.replace(/\[[A-Z0-9_]+_\d+\]/g, '\u25A0');
    const again = scan(bare, opts);
    if (again.blocks.length || again.masks.some((h) => h.locked)) throw new Error('Quét lại bản đã lọc vẫn còn nội dung thuộc danh mục. Không cho xuất.');
    return out;
  }
  function restore(answer, mapping) {
    const by = new Map(mapping.entries.map((e) => [e.tag, e.value]));
    let count = 0; const unknown = new Set();
    const text = answer.replace(/\\?\[\s*([A-Za-z][A-Za-z0-9_\\ ]*?)[\\_ ]+(\d+)\s*\\?\]/g, (m, type, n) => {
      const tag = `[${type.replace(/\\/g, '').replace(/ /g, '_').toUpperCase()}_${n}]`;
      if (by.has(tag)) { count++; return by.get(tag); }
      unknown.add(tag); return m;
    });
    return { text, count, unknown: [...unknown] };
  }

  const api = { clean, fold, keyOf, looksLegacyFont, parseCatalog, makeRule, scan, redact, restore, Mapping };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Engine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
