import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  removeDiacritics, normalizeQuery, parseAddress,
  decodePolyline, encodePolyline,
  buildValhallaRoute, viInstruction, formatDistance, formatDuration, inVietnam,
  assessRisk, validateContribution,
} from './index.ts';

test('removeDiacritics bỏ dấu cả đ/Đ', () => {
  assert.equal(removeDiacritics('Hà Nội'), 'Ha Noi');
  assert.equal(removeDiacritics('Đà Nẵng'), 'Da Nang');
  assert.equal(removeDiacritics('Thừa Thiên Huế'), 'Thua Thien Hue');
  assert.equal(removeDiacritics('Phở bò đặc biệt'), 'Pho bo dac biet');
  // Chuỗi đã ở dạng tổ hợp (NFD) cũng xử lý đúng
  assert.equal(removeDiacritics('Hà Nội'.normalize('NFD')), 'Ha Noi');
});

test('normalizeQuery mở rộng viết tắt', () => {
  assert.equal(normalizeQuery('Q.1, TP.HCM'), 'quan 1 ho chi minh');
  assert.equal(normalizeQuery('p12 q go vap'), 'phuong 12 quan go vap');
  assert.equal(normalizeQuery('KCN Bắc Thăng Long'), 'khu cong nghiep bac thang long');
  assert.equal(normalizeQuery('  Phở   Thìn  HN '), 'pho thin ha noi');
  assert.equal(normalizeQuery('tp.Thủ Đức'), 'thanh pho thu duc');
});

test('parseAddress tách địa chỉ kiểu Việt Nam', () => {
  const a = parseAddress('Số 12 ngõ 34 Hoàng Hoa Thám, Phường Ngọc Hà, Hà Nội');
  assert.equal(a.housenumber, '12');
  assert.equal(a.alley, 'ngõ 34');
  assert.equal(a.street, 'Hoàng Hoa Thám');
  assert.equal(a.ward, 'Phường Ngọc Hà');
  assert.equal(a.province, 'Hà Nội');

  const b = parseAddress('25/7A hẻm 45 Lê Văn Sỹ, P.13, Q.3, TP.HCM');
  assert.equal(b.housenumber, '25/7A');
  assert.equal(b.alley, 'hẻm 45');
  assert.equal(b.street, 'Lê Văn Sỹ');
  assert.equal(b.ward, 'P.13');
  assert.equal(b.district, 'Q.3');
  assert.equal(b.province, 'TP.HCM');

  const c = parseAddress('Chùa Một Cột');
  assert.equal(c.street, 'Chùa Một Cột');
  assert.equal(c.housenumber, undefined);
});

test('polyline mã hoá rồi giải mã trả lại toạ độ', () => {
  const pts: Array<[number, number]> = [[105.852, 21.0285], [105.8342, 21.0368], [106.6602, 10.7626]];
  const back = decodePolyline(encodePolyline(pts));
  assert.equal(back.length, 3);
  back.forEach(([lng, lat], i) => {
    assert.ok(Math.abs(lng - pts[i]![0]) < 1e-6);
    assert.ok(Math.abs(lat - pts[i]![1]) < 1e-6);
  });
});

test('polyline giải mã chuỗi chuẩn (độ chính xác 5)', () => {
  // Ví dụ trong tài liệu Google Polyline
  const pts = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5);
  assert.deepEqual(pts, [[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]);
});

test('buildValhallaRoute: xe máy dùng motor_scooter', () => {
  const req = buildValhallaRoute({ lng: 105.85, lat: 21.03 }, { lng: 105.8, lat: 21.0 }, 'motorbike');
  assert.equal(req.costing, 'motor_scooter');
  assert.deepEqual(req.locations[0], { lat: 21.03, lon: 105.85, type: 'break' });
  assert.ok('motor_scooter' in req.costing_options);
});

test('viInstruction và định dạng tiếng Việt', () => {
  assert.equal(viInstruction({ type: 10, street_names: ['Tràng Tiền'], length: 0.3, time: 60 }), 'Rẽ phải vào Tràng Tiền');
  assert.equal(viInstruction({ type: 26, roundabout_exit_count: 2, length: 0.1, time: 20 }), 'Vào vòng xuyến, ra ở lối thứ 2');
  assert.equal(viInstruction({ type: 4, length: 0, time: 0 }), 'Đã đến nơi');
  assert.equal(formatDistance(0.347), '350 m');
  assert.equal(formatDistance(3.24), '3,2 km');
  assert.equal(formatDistance(42.6), '43 km');
  assert.equal(formatDuration(30), '1 phút');
  assert.equal(formatDuration(3900), '1 giờ 5 phút');
});

test('inVietnam gồm cả Hoàng Sa và Trường Sa', () => {
  assert.ok(inVietnam({ lng: 105.85, lat: 21.03 }));
  assert.ok(inVietnam({ lng: 112.0, lat: 16.5 }));
  assert.ok(inVietnam({ lng: 114.3, lat: 9.8 }));
  assert.ok(!inVietnam({ lng: 100.5, lat: 13.75 })); // Bangkok
});

test('assessRisk xếp mức rủi ro', () => {
  assert.equal(assessRisk({ kind: 'report_issue', payload: {} }), 'low');
  assert.equal(assessRisk({ kind: 'new_place', payload: { category: 'tourism' } }), 'medium');
  assert.equal(assessRisk({ kind: 'new_place', payload: { category: 'shop' } }), 'high');
  assert.equal(assessRisk({ kind: 'edit_place', payload: { changes: { phone: '0901' } } }), 'medium');
  assert.equal(assessRisk({ kind: 'edit_place', payload: { changes: { name: 'X' } } }), 'high');
  assert.equal(assessRisk({ kind: 'close_place', payload: {}, approvedCount: 50 }), 'medium');
});

test('validateContribution', () => {
  assert.ok(validateContribution('new_place', { name: 'Phở Thìn', lat: 21, lng: 105 }).ok);
  assert.ok(!validateContribution('new_place', { name: 'P' }).ok);
  assert.ok(!validateContribution('hack', {}).ok);
  assert.ok(validateContribution('report_issue', { message: 'Đường này cấm xe máy' }).ok);
});

test('hướng dẫn chỉ đường đa ngữ', async () => {
  const { routeInstruction, formatDuration: fd, formatDistance: fdist, TRAVEL_MODE_LABEL } = await import('./index.ts');
  const m = { type: 10, street_names: ['Tràng Tiền'], length: 0.3, time: 60 };
  assert.equal(routeInstruction(m, 'en'), 'Turn right onto Tràng Tiền');
  assert.equal(routeInstruction(m, 'zh'), '右转，进入Tràng Tiền');
  assert.equal(routeInstruction({ type: 26, roundabout_exit_count: 3, length: 0, time: 0 }, 'ko'), '회전교차로 진입 후 3번째 출구');
  assert.equal(routeInstruction({ type: 4, length: 0, time: 0 }, 'ja'), '目的地に到着しました');
  assert.equal(fd(3900, 'en'), '1 h 5 min');
  assert.equal(fd(600, 'ko'), '10분');
  assert.equal(fdist(3.24, 'en'), '3.2 km');
  assert.equal(TRAVEL_MODE_LABEL.zh.motorbike, '摩托车');
});

test('ngành OCOP: tìm bằng nhiều ngôn ngữ, không khớp nửa từ', async () => {
  const { matchOcopSectors, OCOP_SECTORS, OCOP_SECTOR_LABEL } = await import('./index.ts');
  assert.deepEqual(matchOcopSectors('food'), ['food']);
  assert.deepEqual(matchOcopSectors('Thực phẩm khô'), ['food']);
  assert.deepEqual(matchOcopSectors('食品'), ['food']);
  assert.deepEqual(matchOcopSectors('가구'), ['souvenir_decor']);
  assert.deepEqual(matchOcopSectors('teak'), []);
  assert.deepEqual(matchOcopSectors('do'), []);
  for (const l of ['vi', 'en', 'zh', 'ja', 'ko'] as const) for (const s of OCOP_SECTORS) assert.ok(OCOP_SECTOR_LABEL[l][s], `${l}.${s}`);
});

test('cổng doanh nghiệp: kiểm tra hồ sơ tự khai', async () => {
  const { validateEntityProfile, validateProductProfile, passwordProblem, pickText, isEmail } = await import('./business.ts');
  assert.equal(passwordProblem('ngan'), 'password_too_short');
  assert.equal(passwordProblem('chuabaogiocoso'), 'password_needs_letter_and_digit');
  assert.equal(passwordProblem('MatKhau12345'), null);
  assert.ok(isEmail('a.b@example.org') && !isEmail('a@b') && !isEmail('x <y@z.vn>'));
  const ok = validateEntityProfile({ description: { vi: '  Giới thiệu \u0007 ', ja: '' }, seeking: ['export', 'export'], website: 'example.org/a', export_markets: ['jp'], founded_year: '2015', location: { lat: 21.0000004, lng: 105.8 } });
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.deepEqual(ok.value.description, { vi: 'Giới thiệu' });
    assert.deepEqual(ok.value.seeking, ['export']);
    assert.equal(ok.value.website, 'https://example.org/a');
    assert.deepEqual(ok.value.export_markets, ['JP']);
    assert.equal(ok.value.founded_year, 2015);
    assert.deepEqual(ok.value.location, { lat: 21, lng: 105.8 });
    assert.ok(!('public_email' in ok.value), 'trường không gửi thì không đổi');
  }
  const bad = validateEntityProfile({ description: { fr: 'x' }, website: 'javascript:alert(1)', public_email: 'nope', employees_range: '5', location: { lat: 35.68, lng: 139.69 } });
  assert.ok(!bad.ok && bad.errors.length === 5);
  assert.ok(validateProductProfile({ description: { en: 'x'.repeat(5000) } }).ok === false);
  assert.deepEqual(pickText({ en: 'Hi', vi: 'Chào' }, ['ja', 'en']), { text: 'Hi', lang: 'en' });
  assert.equal(pickText({}, ['vi']), null);
});
