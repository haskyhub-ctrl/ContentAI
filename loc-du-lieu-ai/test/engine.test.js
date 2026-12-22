// Toàn bộ dữ liệu dưới đây là BỊA để kiểm thử.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../src/engine.js');
const F = require('../src/files.js');

const rules = E.parseCatalog([
  ['Hành động', 'Nội dung', 'Nhãn', 'Ghi chú'],
  ['Cấm', 'kế hoạch Bông Sen', '', 'thử'], ['Cấm', 'sơ đồ bố trí + kho Hướng Dương'],
  ['Che', 'Kho Hướng Dương', 'CO_SO'], ['Che', 'HS-####/BS*', 'MA_HO_SO'], ['Bỏ qua', 'Trần Hưng Đạo'],
]).rules;
const run = (s, o = {}) => { const r = E.scan(s, { rules, ...o }); return { r, out: ['CAM', 'LOI_FONT'].includes(r.verdict) ? null : E.redact(r, new E.Mapping(), { rules, ...o }) }; };
const gone = (s, ...secrets) => { const { out } = run(s); assert.ok(out !== null, 'bị cấm: ' + s); for (const x of secrets) assert.ok(!out.includes(x), `còn sót "${x}" trong: ${out}`); return out; };

test('dấu mật thì cấm hẳn', () => {
  for (const s of ['MẬT\nBáo cáo', 'Số: 1/BC\tTỐI MẬT\nabc', 'Độ mật: Mật', 'T U Y Ệ T  M Ậ T', 'TOI MAT\nabc', 'M\u200BẬT\nabc', 'MẬT'.normalize('NFD') + '\nabc', 'LƯU HÀNH NỘI BỘ', 'Văn bản đóng dấu TUYỆT MẬT hôm qua', '  Mật  \nabc']) {
    assert.equal(run(s).r.verdict, 'CAM', s);
  }
  assert.throws(() => E.redact(E.scan('MẬT'), new E.Mapping()));
});
test('không nhầm chữ gần giống dấu mật', () => {
  for (const s of ['Bụi bay vào mắt', 'MẮT\nbảo hộ', 'MẶT BẰNG TẦNG 1', 'đổi mật khẩu', 'BẢO MẬT THÔNG TIN', 'trời tối mặt người']) assert.equal(run(s).r.verdict, 'TRONG', s);
  assert.equal(run('Quy định về bí mật nhà nước').r.verdict, 'XEM');
});
test('danh mục: cấm, che, tổ hợp, mẫu', () => {
  assert.equal(run('thực hiện KẾ HOẠCH  bông\nsen').r.verdict, 'CAM');
  assert.equal(run('thuc hien ke hoach bong sen').r.verdict, 'CAM');
  assert.equal(run('Sơ đồ bố trí tại Kho Hướng Dương').r.verdict, 'CAM');
  gone('Kiểm tra KHO HƯỚNG DƯƠNG, hồ sơ HS-1234/BS09.', 'HƯỚNG', '1234');
  assert.ok(run('phố Trần Hưng Đạo').out.includes('Trần Hưng Đạo'));
});
test('danh mục lỗi thì báo, không bỏ qua âm thầm', () => {
  const p = E.parseCatalog([['Cam', 'abc'], ['Xoá', 'abc'], ['Che', 'a'], ['Che', 'Kho Lan', 'KHO_LAN'], ['Che', '']]);
  assert.equal(p.rules.length, 1); assert.equal(p.errors.length, 4);
});
test('dữ liệu cá nhân', () => {
  gone('Ông Nguyễn Văn Thử, sinh ngày 05/03/1980, CCCD 001 080 000 123, trú tại số 5 ngõ 7 phố Giả, phường Thử, SĐT: 0912.345.678.', 'Nguyễn', 'Thử', '1980', '080', '345', 'phố Giả');
  gone('Liên hệ +84 912 345 678 hoặc (024) 3999 8888, thu.gia@example.com', '912', '3999', 'example');
  gone('Xe 29A-123.45, xe 29-H1 678.90, STK: 12345678', '123.45', '678.90', '12345678');
  gone('Đồng chí Đại úy Trần Thử Nghiệm và TRẦN THỬ NGHIỆM, tran thu nghiem', 'Nghiệm', 'NGHIỆM', 'nghiem');
  gone('sinh năm 1975; toạ độ 21.02851, 105.80482; IP 10.1.2.3', '1975', '21.028', '105.8', '10.1.2.3');
  gone('Họ và tên: Giả Định\nĐịa chỉ: thôn Thử, xã Giả\nSố hiệu: 123-456', 'Giả', 'Thử', '123-456');
  gone('CMND 123.456.789', '456');
});
test('giữ nguyên nội dung nghiệp vụ bình thường', () => {
  const s = 'Theo QCVN 06:2022/BXD và Nghị định 105/2025/NĐ-CP, TCVN 3890:2023, kinh phí 1.500.000.000 đồng tại Hà Nội, ngày 15/01/2026, hồ sơ gồm 3 bản, diện tích 1.200 m2.';
  assert.equal(run(s).out, s);
});
test('bảng: che theo tiêu đề cột', () => {
  const o = gone('STT\tHọ và tên\tNgày sinh\tĐịa chỉ\tGhi chú\n1\tGiả Định Thử\t01/02/1990\tThôn Thử\tđạt\n2\tY Moan\t1988\tXã Giả\ttốt', 'Định', '1990', 'Thôn', 'Moan', '1988');
  assert.ok(o.includes('đạt') && o.includes('Ngày sinh'));
});
test('biểu mẫu hai cột, tiêu đề in hoa, số văn bản', () => {
  gone('Họ và tên\tMoan Giả\nĐịa chỉ\tthôn Thử', 'Moan', 'Thử');
  for (const s of ['CÔNG AN TỈNH GIẢ', 'CÁN BỘ CHIẾN SĨ', 'Luật số 55/2024/QH15 và ANH HÙNG LAO ĐỘNG']) assert.equal(run(s).out, s);
});
test('mã thống nhất và khôi phục được', () => {
  const m = new E.Mapping(), t = 'Ông Nguyễn Văn Thử gặp bà Lê Thị Giả. Sau đó ông Thử ra về.';
  const out = E.redact(E.scan(t), m);
  assert.equal((out.match(/\[NGUOI_1\]/g) || []).length, 2);
  const back = E.restore('Gửi \\[NGUOI\\_1\\], [nguoi 2], [NGUOI_9]', m);
  assert.equal(back.count, 2); assert.ok(back.text.includes('Nguyễn Văn Thử')); assert.deepEqual(back.unknown, ['[NGUOI_9]']);
});
test('bỏ che chỉ với phần máy tự đoán; tự che thêm được', () => {
  const { r } = run('Ông Nguyễn Văn Thử ở Kho Hướng Dương');
  const o = { released: new Set(r.masks.map((h) => h.key)) };
  const { out } = run('Ông Nguyễn Văn Thử ở Kho Hướng Dương', o);
  assert.ok(out.includes('Nguyễn Văn Thử') && !out.includes('Hướng Dương'));
  assert.ok(!run('nhà máy abc xyz', { manual: ['abc xyz'] }).out.includes('abc'));
});
test('font cũ TCVN3, VNI bị chặn', () => {
  assert.equal(run('Céng hßa x· héi chñ nghÜa ViÖt Nam §éc lËp').r.verdict, 'LOI_FONT');
  assert.equal(run('Coäng hoøa xaõ hoäi chuû nghóa Vieät Nam').r.verdict, 'LOI_FONT');
});
test('mã hoá danh mục', async () => {
  const s = await F.seal('danh-muc', [{ a: 'Bông Sen' }], 'mat-khau-thu-123');
  assert.ok(!s.includes('Bông'));
  assert.deepEqual(await F.open('danh-muc', s, 'mat-khau-thu-123'), [{ a: 'Bông Sen' }]);
  await assert.rejects(F.open('danh-muc', s, 'sai'), /Sai mật khẩu/);
  await assert.rejects(F.open('doi-chieu', s, 'mat-khau-thu-123'), /không đúng loại/);
});
