import { test } from 'node:test';
import assert from 'node:assert/strict';
import { provinceKey, matchProvince, validateInquiry, pickName, EDITIONS, INQUIRY_CONSENT_VERSION } from './index.ts';

const PROVS = [
  { province_id: 'P1', province_name: 'Thành phố Hà Nội' },
  { province_id: 'P2', province_name: 'Khánh Hòa' },
  { province_id: 'P3', province_name: 'Bắc Ninh' },
];

test('khớp tên tỉnh giữa các nguồn: bỏ tiền tố, bỏ dấu; tên tỉnh cũ không tự quy đổi', () => {
  assert.equal(provinceKey('Tỉnh Khánh Hoà'), provinceKey('Khánh Hòa'));
  assert.equal(matchProvince('Hà Nội', PROVS), 'P1');
  assert.equal(matchProvince('Tỉnh Khánh Hoà', PROVS), 'P2');
  assert.equal(matchProvince('bac ninh', PROVS), 'P3');
  assert.equal(matchProvince('Bắc Giang', PROVS), null);
  assert.equal(matchProvince('', PROVS), null);
});

test('4 phiên bản: ngôn ngữ mặc định và dự phòng', () => {
  assert.deepEqual(Object.keys(EDITIONS).sort(), ['cn', 'jp', 'kr', 'vn-us']);
  assert.equal(EDITIONS.cn.defaultLang, 'zh');
  for (const e of Object.values(EDITIONS)) {
    assert.ok(e.langs.includes('en'), `${e.id} có tiếng Anh dự phòng`);
    assert.ok(e.officialGuides.every((g) => g.url.startsWith('https://')));
  }
  assert.deepEqual(pickName({ en: 'Bac Ninh', ko: '박닌성' }, ['ko', 'en', 'vi'], 'Bắc Ninh'), { name: '박닌성', lang: 'ko' });
  assert.deepEqual(pickName({}, ['ja', 'en'], 'Bắc Ninh'), { name: 'Bắc Ninh', lang: 'vi' });
});

test('form nhà đầu tư: bắt buộc đồng ý, email hợp lệ, bẫy bot, tối thiểu dữ liệu', () => {
  const base = { edition: 'kr', lang: 'ko', target_type: 'province', target_id: 'P3', message: 'We plan a 20 ha electronics plant.', contact_email: 'A@Example.com', consent: true, consent_version: INQUIRY_CONSENT_VERSION };
  const ok = validateInquiry(base);
  assert.ok(ok.ok);
  if (ok.ok) { assert.equal(ok.value.contact_email, 'a@example.com'); assert.equal(ok.value.organization, null); }
  const bad = validateInquiry({ ...base, consent: false, contact_email: 'nope', message: 'hi', land_need_ha: -3, investor_country: 'KOR' });
  assert.ok(!bad.ok);
  if (!bad.ok) for (const f of ['consent', 'contact_email', 'message', 'land_need_ha', 'investor_country']) assert.ok(f in bad.errors, f);
  const spam = validateInquiry({ ...base, website: 'http://spam' });
  assert.ok(!spam.ok && spam.spam);
  assert.ok(!validateInquiry({ ...base, consent_version: '2020-01-01' }).ok);
});
