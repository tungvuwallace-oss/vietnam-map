// Dữ liệu GIẢ LẬP theo đúng cấu trúc trang/tệp của PX-Web Cục Thống kê.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePxForm, parseJsonStat, parsePeriod, legacyKey, legacyMap, cubeRows, type NsoTable } from './adapters/nso.ts';
import { PoliteFetcher, resetFetcherState } from './fetcher.ts';

const FORM = `<form method="post" action="./?rxid=abc" id="aspnetForm">
<input type="hidden" name="__VIEWSTATE" id="__VIEWSTATE" value="VS&amp;1" />
<input type="hidden" name="__EVENTVALIDATION" value="EV" />
<select size="6" name="ctl00$X$ctl01$ValuesListBox" multiple="multiple"><option value="0">CẢ NƯỚC</option><option value="1">Tỉnh A</option></select>
<select size="6" name="ctl00$X$ctl02$ValuesListBox" multiple="multiple"><option value="0">2024</option></select>
<select name="ctl00$X$OutputFormatDropDownList" id="f"><option value="FileTypePX">PX</option><option value="FileTypeJsonStat">JSON</option></select>
<input type="submit" name="ctl00$X$ButtonViewTable" value="Tiếp tục" id="b" />
<dt class="information_unit_heading"> Đơn vị tính </dt><dd> Ngh&#236;n người </dd>
<dt class="information_lastupdated_heading">Cập nhật lần cuối</dt><dd>20/08/2026</dd></form>`;

test('PX-Web: biểu mẫu chọn mọi giá trị + JSON-stat; đơn vị và ngày cập nhật', () => {
  const f = parsePxForm(FORM);
  assert.equal(f.action, './?rxid=abc');
  assert.deepEqual(f.fields, [
    ['__VIEWSTATE', 'VS&1'], ['__EVENTVALIDATION', 'EV'],
    ['ctl00$X$ctl01$ValuesListBox', '0'], ['ctl00$X$ctl01$ValuesListBox', '1'], ['ctl00$X$ctl02$ValuesListBox', '0'],
    ['ctl00$X$OutputFormatDropDownList', 'FileTypeJsonStat'], ['ctl00$X$ButtonViewTable', 'Tiếp tục'],
  ]);
  assert.equal(f.unit, 'Nghìn người');
  assert.equal(f.updated, '2026-08-20');
  assert.throws(() => parsePxForm('<html>lỗi</html>'), /biểu mẫu/);
});

const cube = (areas: string[], years: string[], values: Array<number | null>) => JSON.stringify({ dataset: {
  label: 'Số TEST phân theo địa phương chia theo Địa phương và Năm',
  dimension: { id: ['Địa phương', 'Năm'], size: [areas.length, years.length],
    'Địa phương': { label: 'Địa phương', category: { index: Object.fromEntries(areas.map((_, i) => [String(i), i])), label: Object.fromEntries(areas.map((a, i) => [String(i), a])) } },
    Năm: { label: 'Năm', category: { index: Object.fromEntries(years.map((_, i) => [String(i), i])), label: Object.fromEntries(years.map((y, i) => [String(i), y])) } } },
  value: values } }) + '\u0000';

test('PX-Web: JSON-stat (có NUL cuối), năm sơ bộ, tỉnh cũ → tỉnh mới, không cộng dồn', () => {
  assert.deepEqual(parsePeriod('Sơ bộ 2025'), { year: 2025, status: 'preliminary' });
  assert.deepEqual(parsePeriod('Ước tính 2025'), { year: 2025, status: 'estimate' });
  assert.equal(parsePeriod('2011-2015'), null);
  assert.equal(legacyKey('TP. Hồ Chí Minh'), legacyKey('TP.HCM'));
  assert.equal(legacyKey('Thừa Thiên - Huế'), legacyKey('Thành phố Huế'));
  assert.equal(legacyKey('Ðồng Tháp'), legacyKey('Đồng Tháp'));
  const map = legacyMap([
    { province_id: 'P1', province_name: 'Tỉnh Mới', merger_note: 'Tỉnh A + Tỉnh B' },
    { province_id: 'P2', province_name: 'Thành phố Huế', merger_note: 'Không sắp xếp' },
  ]);
  const c = parseJsonStat(cube(['CẢ NƯỚC', 'Đồng bằng sông Hồng', 'Tỉnh A', 'Tỉnh B', 'Thừa Thiên - Huế', 'Hà Tây'], ['2024', 'Sơ bộ 2025'],
    [100, 101, 50, 51, 10, 11, 20, null, 5, 6, 1, 2]));
  assert.equal(c.cells.length, 11);
  const warn: string[] = [];
  const rows = cubeRows({ db: 'X', table: 'V99.01' } as NsoTable, c, { unit: '%', updated: null }, map, warn);
  const pick = (a: string, y: number) => rows.find((r) => r.legacy_area === a && r.year === y);
  assert.equal(pick('Tỉnh A', 2025)!.province_id, 'P1');
  assert.equal(pick('Tỉnh B', 2025), undefined, 'ô rỗng bị bỏ');
  assert.equal(pick('Tỉnh A', 2025)!.data_status, 'preliminary');
  assert.equal(pick('Thừa Thiên - Huế', 2024)!.province_id, 'P2');
  assert.equal(pick('CẢ NƯỚC', 2024)!.area_kind, 'national');
  assert.equal(pick('Đồng bằng sông Hồng', 2024)!.area_kind, 'region');
  assert.equal(pick('Hà Tây', 2024)!.province_id, null);
  assert.equal(rows[0]!.indicator_name, 'Số TEST');
  assert.ok(rows.every((r) => r.unit === '%' && r.indicator_code === 'NSO:V99.01'));
  assert.match(warn.join(), /Hà Tây/);
  // Hai nhãn cùng khoá → bỏ cả hai
  const dupWarn: string[] = [];
  const dup = cubeRows({ db: 'X', table: 'V99.02' } as NsoTable, parseJsonStat(cube(['Huế', 'Thừa Thiên - Huế'], ['2024'], [1, 2])), { unit: null, updated: null }, map, dupWarn);
  assert.equal(dup.length, 0);
  assert.match(dupWarn.join(), /trùng khoá/);
});

test('fetcher: robots.txt bị ngắt kết nối thì thử lại, không ghi nhớ lỗi mạng', async () => {
  resetFetcherState();
  let robotsCalls = 0;
  const f = (async (u: any) => {
    if (String(u).endsWith('/robots.txt')) { robotsCalls++; if (robotsCalls < 3) throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNRESET' } }); return new Response('User-agent: *\n'); }
    return new Response('ok');
  }) as typeof fetch;
  const fetcher = new PoliteFetcher({ adapter: 'test', minIntervalMs: 0, fetchImpl: f, sleep: async () => {} });
  const r = await fetcher.fetch('https://flaky.example.invalid/data');
  assert.equal(r.text, 'ok');
  assert.equal(robotsCalls, 3);
});
