// Test bộ đọc danh sách OCOP cấp tỉnh. Dữ liệu là GIẢ LẬP theo cấu trúc file/trang thật (tên có chữ TEST).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readXlsxFirstSheet, parseThanhHoaOcop, parseSonLaOcopPage, entityTypeOf, starOf, excelSerialToDate } from './ocop-local.ts';
import { buildOcopRows } from './adapters/ocop-provinces.ts';
import { thanhHoaSample } from './test-xlsx.ts';

test('XLSX: đọc sheet đầu, chuỗi dùng chung, công thức; ngày Excel', () => {
  const { sheetName, rows } = readXlsxFirstSheet(thanhHoaSample());
  assert.equal(sheetName, 'Tổng hợp OCOP');
  assert.equal(rows[3]![1]!.value, 'Tên Sản Phẩm');
  assert.equal(rows[6]![5]!.formula, '=YEAR(E7)+3');
  assert.equal(excelSerialToDate(45191), '2023-09-22');
});

test('Thanh Hoá: cột theo tiêu đề, phần "còn thời hạn", năm hết hạn từ công thức của nguồn; bỏ cột cá nhân', () => {
  const p = parseThanhHoaOcop(readXlsxFirstSheet(thanhHoaSample()).rows);
  assert.equal(p.asOf, '2026-07-31');
  assert.equal(p.records.length, 4);
  const [a, b] = p.records;
  assert.deepEqual([a!.product_name, a!.decision_no, a!.recognition_date, a!.expiry_year, a!.star_rating, a!.status, a!.entity_type, a!.commune],
    ['Chả TEST', '1/QĐ-TEST', '2023-09-22', 2026, 3, 'valid', 'household_business', 'Phường TEST']);
  assert.equal(b!.recognition_date, '2026-06-05');
  assert.equal(b!.expiry_year, 2029, '=YEAR(E7)+3 tính theo đúng công thức của nguồn');
  assert.equal(b!.entity_type, 'cooperative');
  assert.ok(!JSON.stringify(p.records).includes('0900'), 'không đọc số điện thoại');
  assert.ok(!JSON.stringify(p.records).includes('Người TEST'), 'không đọc tên người đại diện');
});

test('Thanh Hoá: ghép chủ thể theo tên + xã; hạn = 36 tháng chỉ khi khớp năm hết hạn của nguồn', () => {
  const p = parseThanhHoaOcop(readXlsxFirstSheet(thanhHoaSample()).rows);
  const b = buildOcopRows(p.records, { prefix: 'TT', sourceId: 'SRC-X', sourceUrl: 'https://example.org/x', sourceTitle: 'x', province: 'Tỉnh TEST', collectedAt: '2026-12-05T00:00:00Z', asOf: p.asOf });
  assert.equal(b.entities.length, 3, 'hai sản phẩm của "Hộ kinh doanh TEST A" cùng xã → một chủ thể');
  const byName = Object.fromEntries(b.products.map((x) => [x.product_name, x]));
  assert.equal(byName['Chả TEST']!.valid_until, '2026-09-22');
  assert.equal(byName['Rượu TEST']!.valid_until, '2029-06-05');
  assert.equal(byName['Cây cảnh TEST']!.valid_until, '', 'năm 2030 lệch 36 tháng → không điền');
  assert.match(byName['Cây cảnh TEST']!.verification_notes!, /không khớp/);
  assert.equal(byName['Chả TEST']!.entity_id, byName['Bánh TEST']!.entity_id);
  for (const e of b.entities) assert.ok(!('public_phone' in e));
});

const slPage = (rows: string[][], pages = 2) => `<span>Ngày cập nhật:</span> <span> 11/10/2026 </span>
<table><tr><th>STT</th><th>Đơn vị hành chính</th><th>Thời gian</th><th>Mã sản phẩm</th><th>Tên sản phẩm</th><th>Xếp hạng</th><th>Chủ thể sản xuất kinh doanh</th><th>Trạng thái</th></tr>
<tr><td>1</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>
${rows.map((r, i) => `<tr><td>${i + 2}</td>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('\n')}</table>
${Array.from({ length: pages }, (_, i) => `<a href="?page=${i + 1}">${i + 1}</a>`).join('')}`;

test('Sơn La: bảng công khai, bỏ dòng trống, tách xã từ địa chỉ, mã trùng khác sản phẩm được giữ cả hai', () => {
  const p = parseSonLaOcopPage(slPage([
    ['Tổ 1, phường TEST Một, tỉnh Sơn La', '2025', '14-1-01-2025', 'Mận TEST  sấy', '4 *', 'Hộ kinh doanh TEST D', 'Còn thời hạn'],
    ['Tổ 1, phường TEST Một, tỉnh Sơn La', '2025', '14-1-01-2025', 'Mận TEST  sấy', '4 *', 'Hộ kinh doanh TEST D', 'Còn thời hạn'],
    ['Bản X, xã TEST Hai, tỉnh Sơn La', '2022', '14-1-02-2022', 'Chè TEST', '3 *', 'HTX TEST E', 'Hết thời hạn'],
    ['Bản X, xã TEST Hai, tỉnh Sơn La', '2022', '14-1-02-2022', 'Trà TEST khác', '3 *', 'Công ty TNHH TEST F', 'Còn thời hạn'],
  ], 3), 1);
  assert.equal(p.lastPage, 3);
  assert.equal(p.updatedAt, '2026-10-11');
  assert.equal(p.records.length, 4);
  assert.deepEqual([p.records[0]!.product_name, p.records[0]!.star_rating, p.records[0]!.commune, p.records[0]!.recognition_year, p.records[0]!.entity_type],
    ['Mận TEST sấy', 4, 'Phường TEST Một', 2025, 'household_business']);
  assert.equal(p.records[2]!.status, 'expired');
  assert.equal(p.records[2]!.entity_type, 'cooperative');
  assert.equal(p.records[3]!.entity_type, 'enterprise');
  const b = buildOcopRows(p.records, { prefix: 'SL', sourceId: 'SRC-X', sourceUrl: 'https://example.org/x', sourceTitle: 'x', province: 'Sơn La', collectedAt: '2026-12-05T00:00:00Z', asOf: p.updatedAt });
  assert.equal(b.products.length, 3);
  assert.equal(b.duplicateRows, 1);
  assert.equal(b.codeConflicts, 1);
  assert.ok(b.products.filter((x) => /cùng mã sản phẩm/.test(x.verification_notes!)).length === 2);
  assert.equal(b.products[0]!.valid_until, '', 'nguồn chỉ có năm → không tự điền ngày hết hạn');
});

test('loại hình và số sao', () => {
  assert.equal(entityTypeOf('Hộ SXKD', 'x'), 'household_business');
  assert.equal(entityTypeOf('Tổ hợp tác', 'x'), 'cooperative_group');
  assert.equal(entityTypeOf(null, 'Cơ sở sản xuất TEST'), 'production_establishment');
  assert.equal(entityTypeOf(null, 'Nguyễn Văn TEST'), 'other');
  assert.deepEqual(['3 sao', '4 *', '5★', '2 sao', ''].map(starOf), [3, 4, 5, null, null]);
});
