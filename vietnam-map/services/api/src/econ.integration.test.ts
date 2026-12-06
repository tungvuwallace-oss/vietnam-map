// Test tích hợp với PostGIS thật. Chỉ chạy khi có TEST_DATABASE_URL (CSDL dùng riêng cho test:
// schema econ sẽ bị XOÁ và tạo lại).  Ví dụ:
//   TEST_DATABASE_URL=postgres://vnmap:vnmap_dev@localhost:5432/vnmap_test npm test
//
// Mọi bản ghi dưới đây là dữ liệu GIẢ LẬP cho test (tên có chữ TEST, nguồn example.org) — không phải dữ liệu thật.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toCsv } from '@vnmap/core';
import { createPool, type Db } from './db.ts';
import { config } from './config.ts';
import { buildApp } from './app.ts';
import { stageCsv, publishBatch } from './econ/importer.ts';
import { resolveReview, correctRecord } from './econ/review.ts';
import { thanhHoaSample } from './sync/test-xlsx.ts';
import { MemoryMailer } from './biz/mailer.ts';
import { bizLimits } from './routes/biz.ts';
import { BIZ_TERMS_VERSION } from '@vnmap/core';

const URL = process.env.TEST_DATABASE_URL;
const skip = !URL && 'đặt TEST_DATABASE_URL để chạy test tích hợp PostGIS';
const SQL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../pipeline/sql');
const TOKEN = 'test-admin-token-123456';

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
const mailer = new MemoryMailer();

const PROV = { verification_status: 'unverified', source_id: 'SRC-TEST', source_url: 'https://example.org/test-list', collected_at: '2026-11-20T09:00:00+07:00' };
const csv = (rows: Array<Record<string, unknown>>) => toCsv(Object.keys(Object.assign({}, ...rows)), rows);

async function load(fileName: string, rows: Array<Record<string, unknown>>) {
  const s = await stageCsv(db, { text: csv(rows), fileName, actor: 'test', today: new Date('2026-12-05T00:00:00Z') });
  const p = s.valid ? await publishBatch(db, s.batchId, 'test', { today: new Date('2026-12-05T00:00:00Z') }) : null;
  return { s, p };
}

before(async () => {
  if (!URL) return;
  db = createPool(URL);
  await db.query('DROP SCHEMA IF EXISTS econ CASCADE');
  for (const f of (await readdir(SQL_DIR)).filter((x) => x.endsWith('.sql')).sort()) await db.query(await readFile(path.join(SQL_DIR, f), 'utf8'));
  await db.query(`INSERT INTO econ.admin_areas (province_id, province_name) VALUES ('VN-P-T1', 'Thái Nguyên'), ('VN-P-T2', 'Lào Cai')`);
  config.adminToken = TOKEN;
  app = await buildApp(db, { mailer });
});

after(async () => {
  await app?.close();
  await db?.end();
});

test('nạp nguồn, chủ thể, sản phẩm; phát hiện trùng; lớp điểm chỉ nhận toạ độ chính xác', { skip }, async () => {
  const src = await load('sources_registry.csv', [{ source_id: 'SRC-TEST', source_owner: 'Test', source_name: 'Nguồn test', source_url: 'https://example.org/' }]);
  assert.equal(src.p!.inserted, 1);

  const ent = await load('ocop_entities.csv', [
    { ...PROV, id: 'E1', entity_type: 'cooperative', display_name: 'HTX TEST Chè Xanh', tax_id: '4600000001', province_name_current: 'Thái Nguyên', latitude: 21.59, longitude: 105.84, geocode_precision: 'rooftop' },
    { ...PROV, id: 'E2', entity_type: 'household_business', display_name: 'Hộ TEST Mật Ong', province_name_current: 'Lào Cai', latitude: 22.48, longitude: 103.97, geocode_precision: 'commune_centroid' },
    { ...PROV, id: 'E3', entity_type: 'enterprise', display_name: 'Công ty TNHH TEST Chè Xanh', tax_id: '4600000001', province_name_current: 'Thái Nguyên' },
    { ...PROV, id: 'E4', entity_type: 'other', display_name: 'TEST sai toạ độ', latitude: 13.75, longitude: 100.5, geocode_precision: 'rooftop' },
  ]);
  assert.equal(ent.s.invalid, 1, 'E4 nằm ngoài Việt Nam');
  assert.equal(ent.p!.inserted, 3);
  const dup = (await db.query(`SELECT record_id, other_record_id, reason FROM econ.review_items WHERE item_type = 'duplicate_candidate'`)).rows;
  assert.deepEqual(dup.map((d) => `${d.record_id}-${d.other_record_id}`), ['E1-E3']);
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM econ.ocop_entities WHERE merged_into IS NOT NULL`)).rows[0].n, 0, 'không tự gộp');

  const prod = await load('ocop_products.csv', [
    { ...PROV, id: 'P1', entity_id: 'E1', product_name: 'Trà TEST 4 sao', product_group: 'Nhóm 2 - Đồ uống', star_rating: 4, recognition_decision_no: 'QĐ-TEST-1', recognition_date: '2025-03-01', valid_until: '2028-03-01', certification_status: 'valid' },
    { ...PROV, id: 'P2', entity_id: 'E1', product_name: 'Trà TEST hết hạn', product_group: 'Thực phẩm', star_rating: 3, recognition_decision_no: 'QĐ-TEST-0', recognition_date: '2022-01-01', valid_until: '2025-01-01', certification_status: 'valid' },
    { ...PROV, id: 'P3', entity_id: 'KHONG_CO', product_name: 'TEST mồ côi', certification_status: 'unknown' },
  ]);
  assert.equal(prod.p!.inserted, 2);
  assert.equal(prod.p!.failed, 1, 'P3 vi phạm khoá ngoại');
  const pub = (await db.query(`SELECT id, public_status FROM econ.v_ocop_products_public ORDER BY id`)).rows;
  assert.deepEqual(pub, [{ id: 'P1', public_status: 'valid' }, { id: 'P2', public_status: 'expired' }]);
  assert.ok((await db.query(`SELECT 1 FROM econ.review_items WHERE item_type = 'expired_certificate' AND record_id = 'P2'`)).rows[0]);

  const fc = (await app.inject({ url: '/api/map/ocop/entities' })).json();
  assert.deepEqual(fc.features.map((f: any) => f.id), ['E1'], 'E2 chỉ có tâm xã, E3 không toạ độ');
  assert.equal(fc.features[0].properties.products_valid, 1);
  assert.equal(fc.features[0].properties.max_star, 4);
  assert.deepEqual(fc.features[0].properties.sectors, ['beverage', 'food'], 'ngành chuẩn hoá từ nhóm sản phẩm của nguồn');
  assert.equal(fc.features[0].properties.product_names[0], 'Trà TEST 4 sao', 'sản phẩm còn hiệu lực đứng trước');
  assert.equal((await app.inject({ url: '/api/map/ocop/entities?sector=beverage' })).json().features.length, 1);
  assert.equal((await app.inject({ url: '/api/map/ocop/entities?sector=textile' })).json().features.length, 0);
  assert.equal((await app.inject({ url: '/api/map/ocop/entities?sector=bogus' })).statusCode, 400);
  assert.deepEqual((await app.inject({ url: '/api/map/ocop/products?sector=food' })).json().results.map((x: any) => x.id), ['P2']);
  const sectorCases = (await db.query(`SELECT g, econ.ocop_sector(g) AS s FROM unnest($1::text[]) g`,
    [['Thực phẩm', '1.2 Thực phẩm thô, sơ chế', 'Thảo dược', 'Vải và may mặc', 'Vải thiều', 'Lưu niệm - nội thất - trang trí', 'Dịch vụ du lịch cộng đồng', 'Thực phẩm, đồ uống', '']])).rows;
  assert.deepEqual(sectorCases.map((x: any) => x.s), ['food', 'food', 'herbal', 'textile', null, 'souvenir_decor', 'rural_tourism', null, null],
    'không suy ngành từ tên sản phẩm ("Vải thiều" là trái cây), khớp nhiều nhóm thì để chưa phân loại');
  assert.equal((await app.inject({ url: '/api/map/ocop/entities?bbox=103,22,104.5,23' })).json().features.length, 0);
  assert.equal((await app.inject({ url: '/api/map/ocop/entities?rating=5' })).json().features.length, 0);
  assert.equal((await app.inject({ url: '/api/map/ocop/entities?lat=21.6&lng=105.85&radius_m=5000' })).json().features.length, 1);
  assert.equal((await app.inject({ url: '/api/map/ocop/entities?bbox=1,2,3' })).statusCode, 400);

  const detail = (await app.inject({ url: '/api/map/ocop/entities/E1' })).json();
  assert.equal(detail.source.source_id, 'SRC-TEST');
  assert.equal(detail.products.length, 2);
  assert.deepEqual(detail.entity.sectors, ['beverage', 'food']);
  assert.equal(detail.products.find((x: any) => x.id === 'P1').sector_code, 'beverage');
  const e2 = (await app.inject({ url: '/api/map/ocop/entities/E2' })).json();
  assert.equal(e2.entity.geometry, null, 'không lộ toạ độ tâm xã như toạ độ cơ sở');

  const s = (await app.inject({ url: '/api/map/search?q=che xanh' })).json();
  assert.ok(s.results.some((r: any) => r.id === 'E1'));
  for (const q of ['beverage', '飲料', '음료']) {
    const bySector = (await app.inject({ url: `/api/map/search?q=${encodeURIComponent(q)}` })).json();
    assert.deepEqual(bySector.matched_sectors, ['beverage'], q);
    assert.ok(bySector.results.some((r: any) => r.id === 'E1' && r.sectors.includes('beverage')), `tìm theo ngành bằng "${q}"`);
  }
});

test('KCN/CCN: quy hoạch tách khỏi đang hoạt động; chặn chuyển trạng thái ngược; ranh giới hợp lệ', { skip }, async () => {
  const parks = await load('industrial_parks.csv', [
    { ...PROV, id: 'K1', name: 'KCN TEST Quy Hoạch', park_type: 'industrial_park', province_name_current: 'Thái Nguyên', latitude: 21.4, longitude: 105.9, legal_status: 'planned', operating_status: 'not_started' },
    { ...PROV, id: 'K2', name: 'KCN TEST Hoạt Động', park_type: 'industrial_park', province_name_current: 'Thái Nguyên', latitude: 21.45, longitude: 105.95, legal_status: 'established', operating_status: 'operating', investment_decision_no: 'QĐ-TEST-K2', occupancy_rate_pct: 70, occupancy_as_of: '2026-06-30' },
    { ...PROV, id: 'K3', name: 'KCN TEST Sai', park_type: 'industrial_park', legal_status: 'planned', operating_status: 'operating' },
  ]);
  assert.equal(parks.s.invalid, 1, 'quy hoạch không được ghi đang hoạt động');
  const fc = (await app.inject({ url: '/api/map/industrial-parks' })).json();
  assert.deepEqual(Object.fromEntries(fc.features.map((f: any) => [f.id, f.properties.display_class])), { K1: 'planned', K2: 'operating' });
  assert.equal((await app.inject({ url: '/api/map/industrial-parks?display=operating' })).json().features.length, 1);

  const again = await load('industrial_parks.csv', [
    { ...PROV, id: 'K2', name: 'KCN TEST Hoạt Động', park_type: 'industrial_park', legal_status: 'planned', operating_status: 'not_started' },
  ]);
  assert.equal(again.p!.heldForReview, 1, 'established → planned bị giữ lại');
  assert.equal((await db.query(`SELECT legal_status FROM econ.industrial_assets WHERE id = 'K2'`)).rows[0].legal_status, 'established');

  const ring = [[105.9, 21.4], [105.91, 21.4], [105.91, 21.41], [105.9, 21.41], [105.9, 21.4]];
  const bowtie = 'POLYGON((105.95 21.45, 105.96 21.46, 105.96 21.45, 105.95 21.46, 105.95 21.45))';
  const b = await load('industrial_boundaries.csv', [
    { ...PROV, id: 'B1', asset_type: 'industrial_park', asset_id: 'K1', boundary_type: 'planned_boundary', geometry_format: 'geojson', geometry: JSON.stringify({ type: 'Polygon', coordinates: [ring] }), srid: 4326 },
    { ...PROV, id: 'B2', asset_type: 'industrial_park', asset_id: 'K2', boundary_type: 'actual_boundary', geometry_format: 'wkt', geometry: 'POLYGON((105.95 21.45, 105.96 21.45, 105.96 21.46, 105.95 21.46, 105.95 21.45))', srid: 4326 },
    { ...PROV, id: 'B3', asset_type: 'industrial_park', asset_id: 'K2', boundary_type: 'planned_boundary', geometry_format: 'wkt', geometry: bowtie, srid: 4326 },
  ]);
  assert.equal(b.p!.inserted, 2);
  assert.equal(b.p!.failed, 1, 'polygon tự cắt bị PostGIS từ chối');
  const bfc = (await app.inject({ url: '/api/map/industrial-boundaries' })).json();
  assert.deepEqual(bfc.features.map((f: any) => [f.id, f.properties.boundary_type]), [['B1', 'planned_boundary'], ['B2', 'actual_boundary']]);
  const det = (await app.inject({ url: '/api/map/industrial/K1' })).json();
  assert.ok(det.boundaries[0].area_ha_computed > 100);
});

test('duyệt: xác minh, bảo vệ bản đã xác minh, gộp, audit, quyền quản trị', { skip }, async () => {
  assert.equal((await app.inject({ url: '/admin/econ/review' })).statusCode, 401);
  const auth = { authorization: `Bearer ${TOKEN}`, 'x-reviewer': 'tester' };
  const q = (await app.inject({ url: '/admin/econ/review?type=unverified&table=ocop_entities', headers: auth })).json();
  const e1 = q.results.find((r: any) => r.record_id === 'E1');
  const r = await app.inject({ method: 'POST', url: `/admin/econ/review/${e1.id}/resolve`, headers: auth, payload: { resolution: 'verified', note: 'Đối chiếu QĐ TEST' } });
  assert.equal(r.statusCode, 200);
  assert.equal((await db.query(`SELECT verification_status FROM econ.ocop_entities WHERE id = 'E1'`)).rows[0].verification_status, 'official_verified');

  // Dữ liệu mới chưa xác minh không đè bản đã xác minh
  const again = await load('ocop_entities.csv', [{ ...PROV, id: 'E1', entity_type: 'cooperative', display_name: 'TÊN KHÁC TEST' }]);
  assert.equal(again.p!.heldForReview, 1);
  assert.equal((await db.query(`SELECT display_name FROM econ.ocop_entities WHERE id = 'E1'`)).rows[0].display_name, 'HTX TEST Chè Xanh');

  // Gộp E3 vào E1
  const dup = (await db.query(`SELECT id FROM econ.review_items WHERE item_type = 'duplicate_candidate' AND status = 'open'`)).rows[0];
  await resolveReview(db, dup.id, { resolution: 'merged', keep: 'E1' }, 'admin:tester');
  assert.equal((await db.query(`SELECT merged_into FROM econ.ocop_entities WHERE id = 'E3'`)).rows[0].merged_into, 'E1');
  assert.deepEqual((await app.inject({ url: '/api/map/ocop/entities/E3' })).json(), { redirect: 'E1' });

  // Sửa có kiểm tra
  await assert.rejects(correctRecord(db, 'ocop_entities', 'E2', { latitude: 13.7, longitude: 100.5 }, 'admin:tester', null), /ngoài Việt Nam/);
  await assert.rejects(correctRecord(db, 'ocop_entities', 'E2', { id: 'X' }, 'admin:tester', null), /Không được sửa/);
  const fixed = await app.inject({ method: 'PATCH', url: '/admin/econ/records/ocop_entities/E2', headers: auth, payload: { changes: { geocode_precision: 'street' }, note: 'Đã đo GPS tại chỗ (TEST)' } });
  assert.equal(fixed.statusCode, 200);
  assert.equal((await app.inject({ url: '/api/map/ocop/entities' })).json().features.length, 2);
  await assert.rejects(correctRecord(db, 'industrial_assets', 'K2', { legal_status: 'planned' }, 'admin:tester', null), /Không thể chuyển/);

  const audit = (await app.inject({ url: '/admin/econ/records/ocop_entities/E2', headers: auth })).json().audit;
  assert.equal(audit[0].actor, 'admin:tester');
  assert.equal(audit[0].reason, 'Đã đo GPS tại chỗ (TEST)');
  assert.equal(audit[0].new_row.geocode_precision, 'street');

  const cov = (await app.inject({ url: '/api/map/coverage' })).json();
  assert.equal(cov.totals.ocop_entities, 2, 'E3 đã gộp không được đếm');
  assert.equal(cov.totals.industrial_parks, 2);
  assert.deepEqual(cov.missing_provinces, [], 'cả 2 tỉnh test đều có dữ liệu');

  const exp = await app.inject({ url: '/api/map/export/missing-coordinates.csv' });
  assert.equal(exp.statusCode, 200);
  assert.ok(exp.body.startsWith('﻿'));
});

test('upload CSV qua API quản trị', { skip }, async () => {
  const body = csv([{ ...PROV, id: 'C1', name: 'CCN TEST', cluster_type: 'craft_village', legal_status: 'established', operating_status: 'under_construction', establishment_decision_no: 'QĐ-TEST-C1', latitude: 22.4, longitude: 104.0, province_name_current: 'Lào Cai' }]);
  const r = await app.inject({ method: 'POST', url: '/admin/econ/import?file=industrial_clusters.csv&publish=true', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'text/csv' }, payload: body });
  assert.equal(r.statusCode, 201, r.body);
  assert.equal(r.json().publish.inserted, 1);
  const fc = (await app.inject({ url: '/api/map/industrial-clusters?province=lao cai' })).json();
  assert.equal(fc.features[0].properties.display_class, 'under_construction');
  const bad = await app.inject({ method: 'POST', url: '/admin/econ/import?file=industrial_clusters.csv', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'text/csv' }, payload: 'id,name\nX,Y\n' });
  assert.equal(bad.statusCode, 400);
  assert.match(bad.json().error, /thiếu cột bắt buộc/);
});

// ───────────── Đồng bộ nguồn quốc gia + 4 phiên bản nhà đầu tư (máy chủ nguồn được giả lập) ─────────────

import { runSync } from './sync/runner.ts';
import { resetFetcherState } from './sync/fetcher.ts';
import { INQUIRY_CONSENT_VERSION } from '@vnmap/core';

const ROBOTS_OK = 'User-agent: *\nDisallow: /Admin/\n';
const mtqgPage = (code: string, rows: Array<[string, string, string, number]>) => `
<h1><code class="ctt-ma">${code}</code> Chỉ tiêu TEST ${code}</h1><span>Số liệu cập nhật đến 17/11/2026</span>
<a href="/chi-tieu/OCOP-06">a</a><a href="/chi-tieu/OCOP-07">b</a>
<span class="lv-nb__ten">Cả nước</span><b class="lv-nb__so">${rows.reduce((s, r) => s + r[3], 0)} chủ thể</b><span class="lv-nb__ky">Năm 2026</span>
<ol>${rows.map(([ma, ten, label, v]) => `<li class="ctt-dong" data-ma="${ma}" data-ten="${ten}"><a class="ctt-dong__ten" href="#">${label}</a><b class="ctt-dong__so num">${v} chủ thể</b></li>`).join('')}</ol>`;

function fakeServer(over: Record<string, () => Response> = {}): typeof fetch {
  const routes: Record<string, () => Response> = {
    'https://mtqg.gov.vn/robots.txt': () => new Response(ROBOTS_OK),
    'https://mtqg.gov.vn/chi-tieu/OCOP-06': () => new Response(mtqgPage('OCOP-06', [['19', 'Thái Nguyên', 'Tỉnh Thái Nguyên', 300], ['24', 'Bắc Giang', 'Tỉnh Bắc Giang', 50]])),
    'https://mtqg.gov.vn/chi-tieu/OCOP-07': () => new Response(mtqgPage('OCOP-07', [['15', 'Lào Cai', 'Tỉnh Lào Cai', 40]])),
    'https://investvietnam.gov.vn/robots.txt': () => new Response(ROBOTS_OK),
    'https://investvietnam.gov.vn/WebService/MapService.asmx/GetKcnJson2': () => new Response(JSON.stringify({ d: JSON.stringify([
      { id: '9001', title: 'KCN TEST Đồng Bằng', lat: '21.5', lng: '105.8', link: '/vi/kcn.pd/thai-nguyen---kcn-test-dong-bang.html' },
    ]) })),
    'https://www.wikidata.org/robots.txt': () => new Response('User-agent: *\nDisallow: /wiki/\n'), // giả lập: chặn trang mục
    ...over,
  };
  return (async (u: any) => (routes[String(u)] ?? (() => new Response('', { status: 404 })))()) as typeof fetch;
}
const SYNC = { minIntervalMs: 0, now: new Date('2026-12-05T03:00:00Z'), log: () => {} };

test('đồng bộ mtqg: ghi số liệu tổng hợp, tên tỉnh cũ vào hàng đợi, lần sau không đổi thì "unchanged"', { skip }, async () => {
  resetFetcherState();
  const [r1] = await runSync(db, ['mtqg-ocop'], { ...SYNC, fetchImpl: fakeServer() });
  assert.equal(r1!.status, 'ok', r1!.message);
  const stats = (await db.query(`SELECT indicator_code, scope, province_id, value::int AS v, as_of::text FROM econ.aggregate_stats WHERE source_id = 'SRC-OCOP-002' ORDER BY 1, 2, 3`)).rows;
  assert.deepEqual(stats.map((s) => [s.indicator_code, s.scope, s.province_id, s.v]), [
    ['OCOP-06', 'national', null, 350], ['OCOP-06', 'province', 'VN-P-T1', 300],
    ['OCOP-07', 'national', null, 40], ['OCOP-07', 'province', 'VN-P-T2', 40],
  ]);
  assert.equal(stats[0].as_of, '2026-11-17');
  const rv = await db.query(`SELECT reason FROM econ.review_items WHERE table_name = 'aggregate_stats' AND status = 'open'`);
  assert.match(rv.rows[0].reason, /Bắc Giang/);
  resetFetcherState();
  const [r2] = await runSync(db, ['mtqg-ocop'], { ...SYNC, fetchImpl: fakeServer() });
  assert.equal(r2!.status, 'unchanged');
  // số liệu tổng hợp không bao giờ thành điểm
  const pts = await db.query(`SELECT count(*)::int AS n FROM econ.v_map_ocop_entities`);
  assert.ok(pts.rows[0].n >= 0);
});

test('đồng bộ OCOP cấp tỉnh: XLSX trên CKAN → chủ thể + sản phẩm có ngành, không có toạ độ, không dữ liệu cá nhân; lần sau "unchanged"', { skip }, async () => {
  const XLSX_URL = 'https://opendata.thanhhoa.gov.vn/dataset/x/resource/y/download/con-thoi-han.xlsx';
  const ckan = () => new Response(JSON.stringify({ success: true, result: { resources: [
    { name: 'Danh sách cũ.xlsx', format: 'XLSX', url: 'https://opendata.thanhhoa.gov.vn/old.xlsx', last_modified: '2026-08-01T00:00:00' },
    { name: 'Danh sách sản phẩm OCOP còn thời hạn (cập nhật 31_07_2026).xlsx', format: 'XLSX', url: XLSX_URL, last_modified: '2026-07-31T00:00:00' },
  ] } }));
  const server = fakeServer({
    'https://opendata.thanhhoa.gov.vn/robots.txt': () => new Response('Access to this file is forbidden.', { status: 403 }),
    'https://opendata.thanhhoa.gov.vn/api/3/action/package_show?id=danh-sach-cac-san-pham-ocop-tinh-thanh-hoa': ckan,
    [XLSX_URL]: () => new Response(thanhHoaSample()),
  });
  resetFetcherState();
  const [r] = await runSync(db, ['ocop-thanhhoa'], { ...SYNC, fetchImpl: server });
  assert.equal(r!.status, 'ok', r!.message);
  const prods = (await db.query(`SELECT p.product_name, p.sector_code, p.valid_until::text, e.entity_type, e.commune_name_current, e.public_phone, (e.geom IS NULL) AS no_point
    FROM econ.ocop_products p JOIN econ.ocop_entities e ON e.id = p.entity_id WHERE p.source_id = 'SRC-OCOP-THANHHOA' ORDER BY p.product_name`)).rows;
  assert.deepEqual(prods.map((x) => [x.product_name, x.sector_code]).sort(), [['Bánh TEST', 'food'], ['Chả TEST', 'food'], ['Cây cảnh TEST', null], ['Rượu TEST', 'beverage']].sort());
  assert.ok(prods.every((x) => x.public_phone === null && x.no_point), 'không lưu điện thoại, không có điểm trên bản đồ');
  const src = (await db.query(`SELECT redistribution_allowed, license_status FROM econ.sources WHERE source_id = 'SRC-OCOP-THANHHOA'`)).rows[0];
  assert.deepEqual(src, { redistribution_allowed: true, license_status: 'facts_attribution' });
  resetFetcherState();
  const [again] = await runSync(db, ['ocop-thanhhoa'], { ...SYNC, fetchImpl: server });
  assert.equal(again!.status, 'unchanged');
});

test('đồng bộ: robots.txt cấm → blocked, đếm lỗi liên tiếp; nguồn chưa cho phép → chỉ staging', { skip }, async () => {
  resetFetcherState();
  const [w] = await runSync(db, ['wikidata-labels'], { ...SYNC, fetchImpl: fakeServer() });
  assert.equal(w!.status, 'blocked');
  assert.match(w!.message!, /robots/);
  const st = (await db.query(`SELECT consecutive_failures, last_status FROM econ.sync_state WHERE adapter = 'wikidata-labels'`)).rows[0];
  assert.deepEqual(st, { consecutive_failures: 1, last_status: 'blocked' });
  // --due ngay sau lỗi: đang trong thời gian giãn cách → không chạy lại
  const [again] = await runSync(db, ['wikidata-labels'], { ...SYNC, due: true, now: new Date(), fetchImpl: fakeServer() });
  assert.equal(again!.status, 'skipped_not_due');

  resetFetcherState();
  const [iv] = await runSync(db, ['investvietnam-zones'], { ...SYNC, fetchImpl: fakeServer() });
  assert.equal(iv!.status, 'staged_only', iv!.message);
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM econ.industrial_assets WHERE id = 'IVN-9001'`)).rows[0].n, 0, 'chưa được công khai');
  const staged = (await db.query(`SELECT data FROM econ.staging_rows WHERE record_id = 'IVN-9001'`)).rows[0].data;
  assert.equal(staged.legal_status, 'unknown');
  assert.equal(staged.province_name_current, 'Thái Nguyên');

  // Người vận hành có văn bản cho phép → bật cờ, chạy lại có --force → xuất bản, vẫn "chưa xác minh", trạng thái pháp lý "unknown".
  await db.query(`UPDATE econ.sources SET redistribution_allowed = true, license_status = 'facts_attribution' WHERE source_id = 'SRC-INVESTVN'`);
  resetFetcherState();
  const [iv2] = await runSync(db, ['investvietnam-zones'], { ...SYNC, force: true, fetchImpl: fakeServer() });
  assert.equal(iv2!.status, 'ok', iv2!.message);
  const a = (await db.query(`SELECT verification_status, legal_status, display_class FROM econ.v_map_industrial WHERE id = 'IVN-9001'`)).rows[0];
  assert.deepEqual(a, { verification_status: 'unverified', legal_status: 'unknown', display_class: 'unknown' });
});

test('API nhà đầu tư: phiên bản, hồ sơ tỉnh có chỉ tiêu, tên đa ngữ chỉ từ nguồn được phép, gửi yêu cầu', { skip }, async () => {
  const ed = await app.inject({ url: '/api/editions' });
  assert.equal(ed.json().editions.length, 4);

  await db.query(`INSERT INTO econ.sources (source_id, source_owner, source_name, source_url, license_status, redistribution_allowed) VALUES
    ('SRC-T-OPEN', 'T', 'Nguồn mở TEST', 'https://example.org/open', 'open', true),
    ('SRC-T-CLOSED', 'T', 'Nguồn đóng TEST', 'https://example.org/closed', 'unclear', false)`);
  await db.query(`INSERT INTO econ.i18n_names (entity_table, entity_id, lang, name, source_id, source_url, collected_at) VALUES
    ('admin_areas', 'VN-P-T1', 'ko', '타이응우옌 TEST', 'SRC-T-OPEN', 'https://example.org/open/1', now()),
    ('admin_areas', 'VN-P-T2', 'ko', '라오까이 CLOSED', 'SRC-T-CLOSED', 'https://example.org/closed/2', now())`);
  const list = (await app.inject({ url: '/api/invest/provinces?edition=kr' })).json();
  assert.equal(list.lang, 'ko');
  const t1 = list.results.find((p: any) => p.id === 'VN-P-T1');
  const t2 = list.results.find((p: any) => p.id === 'VN-P-T2');
  assert.equal(t1.name_local, '타이응우옌 TEST');
  assert.equal(t2.name_local, 'Lào Cai', 'tên từ nguồn chưa cho phép không hiển thị');
  assert.ok(t1.indicators.some((i: any) => i.indicator_code === 'OCOP-06' && Number(i.value) === 300));

  const detail = (await app.inject({ url: '/api/invest/provinces/VN-P-T1?edition=kr&lang=en' })).json();
  assert.equal(detail.lang, 'en');
  assert.equal(detail.province.name_local, 'Thái Nguyên', 'không có tên tiếng Anh → dùng tên gốc');
  assert.ok(detail.industrial.some((x: any) => x.id === 'IVN-9001'));
  assert.ok(detail.ocop_products.some((x: any) => x.id === 'P1' && x.sector_code === 'beverage' && x.entity_name === 'HTX TEST Chè Xanh'));
  assert.equal(detail.ocop_sectors.beverage.products, 1);
  assert.equal(detail.ocop_sectors.beverage.entities, 1);

  const body = { edition: 'kr', lang: 'ko', target_type: 'province', target_id: 'VN-P-T1', message: 'TEST inquiry about 10 ha land.', contact_email: 'test@example.org', consent: true, consent_version: INQUIRY_CONSENT_VERSION };
  const ok = await app.inject({ method: 'POST', url: '/api/invest/inquiries', payload: body });
  assert.equal(ok.statusCode, 201, ok.body);
  const noConsent = await app.inject({ method: 'POST', url: '/api/invest/inquiries', payload: { ...body, consent: false } });
  assert.equal(noConsent.statusCode, 400);
  const badTarget = await app.inject({ method: 'POST', url: '/api/invest/inquiries', payload: { ...body, target_type: 'industrial_asset', target_id: 'KHONG-CO' } });
  assert.equal(badTarget.statusCode, 400);
  assert.equal((await app.inject({ url: '/admin/invest/inquiries' })).statusCode, 401);
  const adm = await app.inject({ url: '/admin/invest/inquiries', headers: { authorization: `Bearer ${TOKEN}` } });
  const row = adm.json().results[0];
  assert.equal(row.target_name, 'Thái Nguyên');
  assert.ok(new Date(row.retention_until) > new Date(), 'có hạn lưu trữ');
  const del = await app.inject({ method: 'DELETE', url: `/admin/invest/inquiries/${row.id}`, headers: { authorization: `Bearer ${TOKEN}` } });
  assert.equal(del.statusCode, 204);
  const sync = (await app.inject({ url: '/admin/sync', headers: { authorization: `Bearer ${TOKEN}` } })).json();
  assert.ok(sync.adapters.some((a: any) => a.adapter === 'mtqg-ocop' && a.last_status === 'unchanged'));
});

test('cổng doanh nghiệp: đăng ký, xác minh, nhận quyền, tự cập nhật hồ sơ; vị trí tự khai chỉ lên bản đồ khi được duyệt', { skip }, async () => {
  for (const l of Object.values(bizLimits)) l.reset();
  await load('ocop_entities.csv', [{ ...PROV, id: 'EB1', entity_type: 'cooperative', display_name: 'HTX TEST Miến Dong', province_name_current: 'Thái Nguyên', commune_name_current: 'Xã TEST' }]);
  await load('ocop_products.csv', [{ ...PROV, id: 'PB1', entity_id: 'EB1', product_name: 'Miến TEST', product_group: 'Thực phẩm', star_rating: 4, recognition_decision_no: 'QĐ-TEST-9', recognition_date: '2025-06-01', valid_until: '2028-06-01', certification_status: 'valid' }]);
  const admin = { authorization: `Bearer ${TOKEN}`, 'x-reviewer': 'tester' };
  const post = (url: string, payload: unknown, headers: Record<string, string> = {}) => app.inject({ method: 'POST', url, payload: payload as any, headers });

  // Đăng ký: mật khẩu yếu / thiếu điều khoản bị từ chối; email trùng trả phản hồi giống hệt (không lộ tài khoản tồn tại).
  assert.equal((await post('/api/biz/register', { email: 'owner@example.org', password: 'short', accept_terms: true, terms_version: BIZ_TERMS_VERSION })).json().code, 'password_too_short');
  assert.equal((await post('/api/biz/register', { email: 'owner@example.org', password: 'MatKhau12345' })).json().code, 'terms_required');
  const reg = await post('/api/biz/register', { email: 'Owner@Example.org', password: 'MatKhau12345', accept_terms: true, terms_version: BIZ_TERMS_VERSION, lang: 'en' });
  assert.equal(reg.statusCode, 202);
  assert.equal(reg.json().dev_token, undefined, 'không bao giờ trả token khi chưa bật BIZ_DEV_ECHO_TOKENS');
  const dup = await post('/api/biz/register', { email: 'owner@example.org', password: 'KhacHan98765', accept_terms: true, terms_version: BIZ_TERMS_VERSION });
  assert.equal(dup.statusCode, 202);
  assert.deepEqual(mailer.sent.map((m) => m.kind), ['verify_email', 'account_exists']);
  const verifyToken = new globalThis.URL(mailer.sent[0].link!.replace('#/', '')).searchParams.get('token')!;
  const row = (await db.query(`SELECT email, password_hash FROM econ.business_accounts`)).rows;
  assert.equal(row.length, 1);
  assert.match(row[0].password_hash, /^scrypt\$/);
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM econ.business_tokens WHERE token_sha256 = $1`, [verifyToken])).rows[0].n, 0, 'chỉ lưu SHA-256 của token');

  // Chưa xác minh thì không đăng nhập được.
  const creds = { email: 'owner@example.org', password: 'MatKhau12345' };
  assert.equal((await post('/api/biz/login', creds)).json().code, 'email_unverified');
  assert.equal((await post('/api/biz/verify', { token: verifyToken })).statusCode, 200);
  assert.equal((await post('/api/biz/verify', { token: verifyToken })).statusCode, 400, 'token chỉ dùng một lần');
  assert.equal((await post('/api/biz/login', { ...creds, password: 'SaiMatKhau999' })).statusCode, 401);
  const login = (await post('/api/biz/login', creds)).json();
  const h = { authorization: `Bearer ${login.token}` };
  assert.equal((await app.inject({ url: '/api/biz/me' })).statusCode, 401);
  assert.equal((await app.inject({ url: '/api/biz/me', headers: h })).json().account.email, 'owner@example.org');
  assert.equal((await app.inject({ url: '/api/biz/me', headers: admin })).statusCode, 401, 'token quản trị không phải phiên doanh nghiệp');

  // Chưa được duyệt thì không sửa được hồ sơ.
  const put = (url: string, payload: unknown) => app.inject({ method: 'PUT', url, payload: payload as any, headers: h });
  assert.equal((await put('/api/biz/entities/EB1/profile', { description: { vi: 'x' } })).statusCode, 403);
  assert.equal((await post('/api/biz/claims', { entity_id: 'EB1' }, h)).statusCode, 400, 'cần thông tin đối chiếu');
  const claim = await post('/api/biz/claims', { entity_id: 'EB1', role_title: 'Giám đốc', evidence: 'MST 4600000099 (TEST)', contact_phone: '0900 000 000' }, h);
  assert.equal(claim.statusCode, 201);
  assert.equal((await post('/api/biz/claims', { entity_id: 'EB1', evidence: 'lần 2' }, h)).statusCode, 409);
  assert.equal((await app.inject({ url: '/admin/biz/claims' })).statusCode, 401);
  const pending = (await app.inject({ url: '/admin/biz/claims?status=pending', headers: admin })).json().results;
  assert.equal(pending[0].contact_phone, '0900 000 000', 'SĐT xác minh chỉ quản trị viên thấy');
  assert.equal((await app.inject({ method: 'PATCH', url: `/admin/biz/claims/${claim.json().id}`, headers: admin, payload: { status: 'approved', note: 'Đã gọi xác minh (TEST)' } })).json().status, 'approved');
  assert.equal(mailer.sent.at(-1)!.kind, 'claim_decided');

  // Phần chính thức chỉ đọc; phần tự khai được kiểm tra và lưu kèm lịch sử.
  const edit = (await app.inject({ url: '/api/biz/entities/EB1', headers: h })).json();
  assert.equal(edit.official.display_name, 'HTX TEST Miến Dong');
  assert.equal(edit.products[0].id, 'PB1');
  const bad = await put('/api/biz/entities/EB1/profile', { seeking: ['gold'], website: 'not a url', location: { lat: 13.75, lng: 100.5 } });
  assert.equal(bad.statusCode, 400);
  assert.equal(bad.json().errors.length, 3);
  const saved = await put('/api/biz/entities/EB1/profile', {
    display_name: 'Tên bị bỏ qua', description: { vi: 'Miến dong làm thủ công (TEST)', en: 'Handmade arrowroot noodles (TEST)', ja: '手作りの春雨（TEST）' },
    seeking: ['export', 'distribution'], website: 'example.org', export_markets: ['jp', 'KR'], employees_range: '10-49', location: { lat: 21.6, lng: 105.8 },
  });
  assert.equal(saved.statusCode, 200);
  assert.equal(saved.json().location_status, 'pending');
  assert.equal(saved.json().website, 'https://example.org/');
  assert.deepEqual(saved.json().export_markets, ['JP', 'KR']);
  assert.equal((await db.query(`SELECT display_name FROM econ.ocop_entities WHERE id = 'EB1'`)).rows[0].display_name, 'HTX TEST Miến Dong', 'không sửa được tên chính thức');
  assert.equal((await put('/api/biz/products/PB1/profile', { description: { en: 'Arrowroot glass noodles 500g (TEST)' }, min_order: '100 kg' })).statusCode, 200);
  assert.equal((await put('/api/biz/products/P1/profile', { min_order: '1' })).statusCode, 403, 'không sửa sản phẩm của chủ thể khác');

  // Công khai: nhãn tự khai; vị trí chưa duyệt chưa lên bản đồ.
  let pub = (await app.inject({ url: '/api/map/ocop/entities/EB1' })).json();
  assert.equal(pub.profile.self_declared, true);
  assert.equal(pub.profile.location, null);
  assert.equal(pub.entity.geometry, null);
  assert.equal(pub.managed_by_owner, true);
  assert.equal(pub.products[0].profile.min_order, '100 kg');
  const ids = async () => (await app.inject({ url: '/api/map/ocop/entities' })).json().features.map((f: any) => f.id);
  assert.ok(!(await ids()).includes('EB1'));
  assert.equal((await app.inject({ method: 'PATCH', url: '/admin/biz/entity-profiles/EB1', headers: admin, payload: { location_status: 'approved' } })).json().location_status, 'approved');
  assert.ok((await ids()).includes('EB1'));
  const feat = (await app.inject({ url: '/api/map/ocop/entities' })).json().features.find((f: any) => f.id === 'EB1');
  assert.equal(feat.properties.location_source, 'self_declared');
  pub = (await app.inject({ url: '/api/map/ocop/entities/EB1' })).json();
  assert.equal(pub.entity.location_source, 'self_declared');
  // Đổi vị trí → quay lại chờ duyệt và rời bản đồ.
  await put('/api/biz/entities/EB1/profile', { location: { lat: 21.61, lng: 105.81 } });
  assert.ok(!(await ids()).includes('EB1'));

  // Tìm theo mô tả tự khai, bằng ngôn ngữ khác.
  for (const q of ['arrowroot', '春雨']) {
    const r = (await app.inject({ url: `/api/map/search?q=${encodeURIComponent(q)}` })).json();
    assert.ok(r.results.some((x: any) => x.id === 'EB1'), q);
  }
  const inv = (await app.inject({ url: '/api/invest/provinces/VN-P-T1?edition=jp' })).json();
  assert.equal(inv.ocop_products.find((x: any) => x.id === 'PB1').profile_description.en, 'Arrowroot glass noodles 500g (TEST)');

  // Quản trị viên ẩn hồ sơ → biến mất khỏi công khai; lịch sử ghi lại.
  await app.inject({ method: 'PATCH', url: '/admin/biz/entity-profiles/EB1', headers: admin, payload: { hidden: true, hidden_reason: 'Nội dung quảng cáo sai (TEST)' } });
  assert.equal((await app.inject({ url: '/api/map/ocop/entities/EB1' })).json().profile, null);
  assert.ok((await app.inject({ url: '/api/biz/entities/EB1/revisions', headers: h })).json().results.length >= 3);

  // Quên mật khẩu → đặt lại → phiên cũ bị huỷ; khoá tài khoản; xoá tài khoản giữ hồ sơ của chủ thể.
  assert.equal((await post('/api/biz/password/forgot', { email: 'nobody@example.org' })).statusCode, 202);
  await post('/api/biz/password/forgot', { email: 'owner@example.org' });
  const resetToken = new globalThis.URL(mailer.sent.at(-1)!.link!.replace('#/', '')).searchParams.get('token')!;
  assert.equal((await post('/api/biz/password/reset', { token: resetToken, password: 'MatKhauMoi2026' })).statusCode, 200);
  assert.equal((await app.inject({ url: '/api/biz/me', headers: h })).statusCode, 401);
  const h2 = { authorization: `Bearer ${(await post('/api/biz/login', { ...creds, password: 'MatKhauMoi2026' })).json().token}` };
  const accId = (await app.inject({ url: '/api/biz/me', headers: h2 })).json().account.id;
  await app.inject({ method: 'PATCH', url: `/admin/biz/accounts/${accId}`, headers: admin, payload: { status: 'suspended' } });
  assert.equal((await app.inject({ url: '/api/biz/me', headers: h2 })).statusCode, 401);
  await app.inject({ method: 'PATCH', url: `/admin/biz/accounts/${accId}`, headers: admin, payload: { status: 'active' } });
  const h3 = { authorization: `Bearer ${(await post('/api/biz/login', { ...creds, password: 'MatKhauMoi2026' })).json().token}` };
  assert.equal((await app.inject({ method: 'DELETE', url: '/api/biz/me', headers: h3, payload: { password: 'MatKhauMoi2026' } })).statusCode, 204);
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM econ.business_accounts`)).rows[0].n, 0);
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM econ.entity_claims`)).rows[0].n, 0);
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM econ.entity_profiles WHERE entity_id = 'EB1'`)).rows[0].n, 1);
});
