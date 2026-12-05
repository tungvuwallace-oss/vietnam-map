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

const URL = process.env.TEST_DATABASE_URL;
const skip = !URL && 'đặt TEST_DATABASE_URL để chạy test tích hợp PostGIS';
const SQL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../pipeline/sql');
const TOKEN = 'test-admin-token-123456';

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;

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
  app = await buildApp(db);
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
    { ...PROV, id: 'P1', entity_id: 'E1', product_name: 'Trà TEST 4 sao', star_rating: 4, recognition_decision_no: 'QĐ-TEST-1', recognition_date: '2025-03-01', valid_until: '2028-03-01', certification_status: 'valid' },
    { ...PROV, id: 'P2', entity_id: 'E1', product_name: 'Trà TEST hết hạn', star_rating: 3, recognition_decision_no: 'QĐ-TEST-0', recognition_date: '2022-01-01', valid_until: '2025-01-01', certification_status: 'valid' },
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
  assert.equal((await app.inject({ url: '/api/map/ocop/entities?bbox=103,22,104.5,23' })).json().features.length, 0);
  assert.equal((await app.inject({ url: '/api/map/ocop/entities?rating=5' })).json().features.length, 0);
  assert.equal((await app.inject({ url: '/api/map/ocop/entities?lat=21.6&lng=105.85&radius_m=5000' })).json().features.length, 1);
  assert.equal((await app.inject({ url: '/api/map/ocop/entities?bbox=1,2,3' })).statusCode, 400);

  const detail = (await app.inject({ url: '/api/map/ocop/entities/E1' })).json();
  assert.equal(detail.source.source_id, 'SRC-TEST');
  assert.equal(detail.products.length, 2);
  const e2 = (await app.inject({ url: '/api/map/ocop/entities/E2' })).json();
  assert.equal(e2.entity.geometry, null, 'không lộ toạ độ tâm xã như toạ độ cơ sở');

  const s = (await app.inject({ url: '/api/map/search?q=che xanh' })).json();
  assert.ok(s.results.some((r: any) => r.id === 'E1'));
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
