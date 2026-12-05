import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateEconRecord, ocopPublicStatus, industrialDisplayClass, isPointPublishable,
  canTransitionVerification, canTransitionLegal, findDuplicateCandidates, nameSimilarity,
  checkGeometryText, parseCsv, toCsv,
} from './index.ts';

const TODAY = new Date('2026-12-05T00:00:00Z');
// Bản ghi mẫu chỉ phục vụ test — không phải dữ liệu thật.
const PROV = {
  verification_status: 'unverified', source_id: 'SRC-TEST', source_url: 'https://example.gov.vn/ds',
  collected_at: '2026-12-01T08:00:00+07:00',
};

test('ocop_entities: hợp lệ và chuẩn hoá giá trị', () => {
  const r = validateEconRecord('ocop_entities', {
    ...PROV, id: 'E1', entity_type: 'cooperative', display_name: 'HTX Thử Nghiệm',
    latitude: '21.03', longitude: '105.85', geocode_precision: 'street', tax_id: '0101234567',
  }, { today: TODAY, knownSources: new Set(['SRC-TEST']) });
  assert.deepEqual(r.errors, []);
  assert.equal(r.value.latitude, 21.03);
  assert.equal(r.value.website, null);
});

test('thiếu nguồn, sai enum, nguồn chưa đăng ký đều là lỗi', () => {
  const r = validateEconRecord('ocop_entities', {
    id: 'E2', entity_type: 'company', display_name: 'X', verification_status: 'verified', source_id: 'SRC-X',
  }, { today: TODAY, knownSources: new Set(['SRC-TEST']) });
  const fields = r.errors.map((e) => e.field);
  assert.ok(!r.ok);
  for (const f of ['entity_type', 'verification_status', 'source_url', 'collected_at', 'source_id']) assert.ok(fields.includes(f), f);
});

test('toạ độ ngoài Việt Nam / bị đảo / thiếu một nửa', () => {
  const base = { ...PROV, id: 'E3', entity_type: 'other', display_name: 'Y', geocode_precision: 'rooftop' };
  assert.match(validateEconRecord('ocop_entities', { ...base, latitude: '13.75', longitude: '100.5' }, { today: TODAY }).errors[0]!.message, /ngoài Việt Nam/);
  assert.match(validateEconRecord('ocop_entities', { ...base, latitude: '10.5', longitude: '20.9' }, { today: TODAY }).errors[0]!.message, /ngoài Việt Nam/);
  assert.ok(validateEconRecord('ocop_entities', { ...base, latitude: '21' }, { today: TODAY }).errors.some((e) => e.field === 'longitude'));
  const noPrecision = validateEconRecord('ocop_entities', { ...base, geocode_precision: '', latitude: '21', longitude: '105.8' }, { today: TODAY });
  assert.ok(noPrecision.ok);
  assert.ok(noPrecision.warnings.some((w) => w.field === 'geocode_precision'));
});

test('ocop_products: hạng sao, thứ tự ngày, chứng nhận hết hạn', () => {
  const base = { ...PROV, id: 'P1', entity_id: 'E1', product_name: 'Trà thử', certification_status: 'valid', recognition_decision_no: 'QĐ-1' };
  assert.ok(validateEconRecord('ocop_products', { ...base, star_rating: '6' }, { today: TODAY }).errors.some((e) => e.field === 'star_rating'));
  assert.ok(validateEconRecord('ocop_products', { ...base, star_rating: '3.5' }, { today: TODAY }).errors.some((e) => e.field === 'star_rating'));
  assert.ok(validateEconRecord('ocop_products', { ...base, star_rating: '4', recognition_date: '2025-05-01', valid_until: '2024-05-01' }, { today: TODAY })
    .errors.some((e) => e.field === 'valid_until'));
  const expired = validateEconRecord('ocop_products', { ...base, star_rating: '4', recognition_date: '2022-01-10', valid_until: '2025-01-10' }, { today: TODAY });
  assert.ok(expired.ok);
  assert.ok(expired.warnings.some((w) => w.field === 'certification_status'));
  assert.ok(validateEconRecord('ocop_products', { ...base, recognition_date: '2026-02-30' }, { today: TODAY }).errors.some((e) => e.field === 'recognition_date'));
  assert.ok(validateEconRecord('ocop_products', { ...base, recognition_date: '2027-01-01' }, { today: TODAY }).errors.some((e) => /tương lai/.test(e.message)));
});

test('KCN/CCN: quy hoạch không được ghi đang hoạt động; lấp đầy cần ngày số liệu', () => {
  const base = { ...PROV, id: 'K1', name: 'KCN Thử', park_type: 'industrial_park' };
  const planned = validateEconRecord('industrial_parks', { ...base, legal_status: 'planned', operating_status: 'operating' }, { today: TODAY });
  assert.ok(planned.errors.some((e) => e.field === 'operating_status'));
  const occ = validateEconRecord('industrial_parks', { ...base, legal_status: 'established', operating_status: 'operating', occupancy_rate_pct: '80' }, { today: TODAY });
  assert.ok(occ.errors.some((e) => e.field === 'occupancy_as_of'));
  assert.ok(occ.warnings.some((w) => w.field === 'investment_decision_no'));
  const pct = validateEconRecord('industrial_clusters', { ...PROV, id: 'C1', name: 'CCN Thử', cluster_type: 'general', legal_status: 'unknown', operating_status: 'unknown', occupancy_rate_pct: '120', occupancy_as_of: '2026-06-30' }, { today: TODAY });
  assert.ok(pct.errors.some((e) => e.field === 'occupancy_rate_pct'));
});

test('ranh giới: GeoJSON/WKT', () => {
  const ring = [[105.8, 21.0], [105.81, 21.0], [105.81, 21.01], [105.8, 21.0]];
  assert.equal(checkGeometryText('geojson', JSON.stringify({ type: 'Polygon', coordinates: [ring] })), null);
  assert.match(checkGeometryText('geojson', JSON.stringify({ type: 'Polygon', coordinates: [ring.slice(0, 3)] }))!, /4 điểm/);
  assert.match(checkGeometryText('geojson', JSON.stringify({ type: 'Polygon', coordinates: [ring.map(([x, y]) => [y, x])] }))!, /ngoài Việt Nam/);
  assert.match(checkGeometryText('geojson', JSON.stringify({ type: 'Point', coordinates: [105, 21] }))!, /Polygon/);
  assert.equal(checkGeometryText('wkt', 'MULTIPOLYGON(((105.8 21, 105.81 21, 105.81 21.01, 105.8 21)))'), null);
  assert.ok(checkGeometryText('wkt', 'POINT(105 21)'));
});

test('ocopPublicStatus phản ánh ngày hết hạn', () => {
  assert.equal(ocopPublicStatus({ certification_status: 'valid', valid_until: '2027-01-01' }, TODAY), 'valid');
  assert.equal(ocopPublicStatus({ certification_status: 'valid', valid_until: '2026-12-04' }, TODAY), 'expired');
  assert.equal(ocopPublicStatus({ certification_status: 'valid', valid_until: '2026-12-05' }, TODAY), 'valid');
  assert.equal(ocopPublicStatus({ certification_status: 'revoked', valid_until: '2030-01-01' }, TODAY), 'revoked');
  assert.equal(ocopPublicStatus({ certification_status: null }, TODAY), 'unknown');
});

test('industrialDisplayClass: quy hoạch luôn là quy hoạch', () => {
  assert.equal(industrialDisplayClass('planned', 'operating'), 'planned');
  assert.equal(industrialDisplayClass('established', 'operating'), 'operating');
  assert.equal(industrialDisplayClass('expanded', 'under_construction'), 'under_construction');
  assert.equal(industrialDisplayClass('established', 'unknown'), 'established');
  assert.equal(industrialDisplayClass('established', 'suspended'), 'inactive');
  assert.equal(industrialDisplayClass('unknown', 'operating'), 'unknown');
});

test('isPointPublishable: tâm xã không lên lớp điểm', () => {
  const r = { latitude: 21, longitude: 105.8, verification_status: 'unverified' as const };
  assert.ok(isPointPublishable({ ...r, geocode_precision: 'rooftop' }));
  assert.ok(!isPointPublishable({ ...r, geocode_precision: 'commune_centroid' }));
  assert.ok(!isPointPublishable({ ...r, geocode_precision: 'street', verification_status: 'rejected' }));
  assert.ok(!isPointPublishable({ ...r, latitude: null, geocode_precision: 'rooftop' }));
  assert.ok(isPointPublishable({ ...r, geocode_precision: null }, false)); // KCN/CCN dùng tâm khu
});

test('chuyển trạng thái xác minh / pháp lý', () => {
  assert.ok(canTransitionVerification('unverified', 'official_verified'));
  assert.ok(canTransitionVerification('rejected', 'unverified'));
  assert.ok(!canTransitionVerification('rejected', 'official_verified'));
  assert.ok(canTransitionLegal('planned', 'established'));
  assert.ok(!canTransitionLegal('established', 'planned'));
  assert.ok(!canTransitionLegal('terminated', 'established'));
  assert.ok(canTransitionLegal('expanded', 'expanded'));
});

test('findDuplicateCandidates: thận trọng, không tự gộp', () => {
  const c = findDuplicateCandidates([
    { id: 'a', name: 'Công ty TNHH Chè Thái Nguyên Xanh', tax_id: '4600000001', province: 'Thái Nguyên' },
    { id: 'b', name: 'Chè Thái Nguyên Xanh', tax_id: '4600000001', province: 'Thái Nguyên' },
    { id: 'c', name: 'HTX Chè Thái Nguyên Xanh', province: 'Thái Nguyên' },
    { id: 'd', name: 'HTX Chè Thái Nguyên Xanh', province: 'Tuyên Quang' },
    { id: 'e', name: 'HTX Mật ong Bản Thử', address: 'Thôn 1, xã A', province: 'Lào Cai' },
    { id: 'f', name: 'HTX  mật ong bản thử', address: 'thôn 1 xã a', province: 'Lào Cai' },
    { id: 'g', name: 'Cụm công nghiệp Thử Nghiệm 1', province: 'Hà Tĩnh' },
    { id: 'h', name: 'Cụm công nghiệp Thử Nghiệm 2', province: 'Hà Tĩnh' },
  ]);
  const pairs = Object.fromEntries(c.map((x) => [`${x.a}${x.b}`, x.reason]));
  assert.equal(pairs.ab, 'same_tax_id');
  assert.equal(pairs.ac, 'similar_name_same_province');
  assert.equal(pairs.ef, 'same_name_address');
  assert.equal(pairs.cd, undefined, 'khác tỉnh, không có MST → không ghép theo tên');
  assert.equal(pairs.gh, undefined, 'chỉ khác số thứ tự → không ghép theo tên');
  assert.ok(nameSimilarity('Chè Tân Cương', 'Mật ong Hà Giang') < 0.5);
});

test('parseCsv/toCsv: BOM, ngoặc kép, xuống dòng trong ô', () => {
  const csv = toCsv(['id', 'name', 'note'], [{ id: '1', name: 'Phở "Thìn", HN', note: 'dòng 1\ndòng 2' }, { id: '2', name: null, note: '' }]);
  assert.ok(csv.startsWith('﻿'));
  const { headers, rows } = parseCsv(csv);
  assert.deepEqual(headers, ['id', 'name', 'note']);
  assert.equal(rows[0]!.name, 'Phở "Thìn", HN');
  assert.equal(rows[0]!.note, 'dòng 1\ndòng 2');
  assert.equal(rows[1]!.name, '');
  assert.equal(rows.length, 2);
});
