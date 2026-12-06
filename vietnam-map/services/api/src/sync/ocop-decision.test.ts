// Dữ liệu GIẢ LẬP (tên có chữ TEST) theo đúng cấu trúc bảng mà pdfplumber trả cho phụ lục quyết định OCOP.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOcopDecisionTables, type PdfTables } from './ocop-decision.ts';
import { buildOcopRows } from './adapters/ocop-provinces.ts';

const H = ['TT', 'Tên sản phẩm', 'Tên Chủ thể/Tổ chức', 'Địa chỉ\n(Xã/phường)', 'Tổng điểm\nbình quân', 'Hạng sao\nđược công\nnhận', 'Ghi\nchú'];
const meta = { decision_no: '1/QĐ-TEST', decision_date: '2026-08-20', valid_until: '2029-08-20', issuer: 'UBND tỉnh TEST', expected_products: 4 };
const tables = (rows4: Array<Array<string | null>>): PdfTables => ({
  pages: [
    { page: 1, chars: 900, tables: [[['Điều 1. Công nhận …']]] },
    { page: 2, chars: 800, tables: [[H, ['I', 'Sản phẩm phân hạng lần đầu: 03 sản phẩm.', null, null, null, null, null],
      ['1', 'Trà TEST', 'Công ty TEST chế\nbiến', 'Xã A', '66,0', '3 sao', ''],
      ['2', 'Bột TEST', null, null, '67,0', '3 sao', ''],
      ['3', 'Mật ong TEST', 'Hộ kinh doanh TEST', 'Xã B', '54,9', '3 sao', '']]] },
    { page: 3, chars: 500, tables: [[H, ...rows4]] },
  ],
});

test('phụ lục quyết định OCOP: ô gộp điền xuống, bỏ dòng mục, tiêu đề lặp mỗi trang', () => {
  const r = parseOcopDecisionTables(tables([['II', 'Sản phẩm nâng hạng: 01 sản phẩm.', null, null, null, null, null], ['1', 'Trà TEST\nđặc biệt', 'Công ty TEST chế biến', 'Xã A', '79,4', '4 sao', '']]), meta);
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.records.map((x) => [x.product_name, x.entity_name, x.commune, x.star_rating]), [
    ['Trà TEST', 'Công ty TEST chế biến', 'Xã A', 3], ['Bột TEST', 'Công ty TEST chế biến', 'Xã A', 3],
    ['Mật ong TEST', 'Hộ kinh doanh TEST', 'Xã B', 3], ['Trà TEST đặc biệt', 'Công ty TEST chế biến', 'Xã A', 4],
  ]);
  assert.equal(r.records[2]!.entity_type, 'household_business');
  const built = buildOcopRows(r.records, { prefix: 'TT', sourceId: 'S', sourceUrl: 'https://example.org', sourceTitle: 't', province: 'P', collectedAt: '2026-12-05T00:00:00Z', asOf: null });
  assert.equal(built.entities.length, 2, 'cùng tên + cùng xã → một chủ thể');
  assert.ok(built.products.every((p) => p.valid_until === '2029-08-20' && p.product_group === ''), 'thời hạn theo quyết định; không đoán nhóm ngành');
  assert.ok(built.entities.every((e) => !('latitude' in e)), 'không có toạ độ');
});

test('phụ lục quyết định OCOP: lệch số lượng so với văn bản → báo lỗi (không xuất bản)', () => {
  const r = parseOcopDecisionTables(tables([['II', 'Sản phẩm nâng hạng: 02 sản phẩm.', null, null, null, null, null], ['1', 'Trà TEST', 'Công ty TEST', 'Xã A', '79,4', '4 sao', '']]), meta);
  assert.ok(r.problems.some((p) => /văn bản ghi 2, đọc được 1/.test(p)));
  const bad = parseOcopDecisionTables(tables([['1', 'SP TEST', 'Công ty TEST', 'Xã A', '70', 'chưa rõ', '']]), meta);
  assert.ok(bad.problems.some((p) => /hạng sao/.test(p)));
  const scan = parseOcopDecisionTables({ pages: [{ page: 1, chars: 0, tables: [] }] }, meta);
  assert.ok(scan.problems.some((p) => /scan/.test(p)));
});

test('registry quyết định: tệp nội bộ phải có sha256, nơi gửi và nằm trong data/decisions', async () => {
  const { decisionDocProblems } = await import('./adapters/ocop-provinces.ts');
  const base = { decision_no: 'TEST', decision_date: '2026-01-01', valid_until: '2029-01-01', issuer: 'TEST', expected_products: 1, title: 'TEST', page_url: 'https://example.invalid/' };
  assert.deepEqual(decisionDocProblems({ ...base, file_url: 'https://example.invalid/a.pdf' }), []);
  assert.equal(decisionDocProblems(base).length, 1); // không có tệp nào
  assert.equal(decisionDocProblems({ ...base, file_url: 'https://example.invalid/a.pdf', local_file: 'a.pdf' }).length >= 1, true);
  assert.equal(decisionDocProblems({ ...base, local_file: 'a.pdf' }).length, 2); // thiếu sha256, received_from
  const ok = { ...base, local_file: 'qn/a.pdf', sha256: 'a'.repeat(64), received_from: 'TEST gửi' };
  assert.deepEqual(decisionDocProblems(ok), []);
  assert.equal(decisionDocProblems({ ...ok, local_file: '../a.pdf' }).length, 1);
  assert.equal(decisionDocProblems({ ...ok, local_file: '/etc/a.pdf' }).length, 1);
});
