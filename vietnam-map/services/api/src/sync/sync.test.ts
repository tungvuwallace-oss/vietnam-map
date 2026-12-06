// Test đơn vị cho robots.txt, bộ tải và bộ đọc nguồn. Dữ liệu mẫu là HTML/JSON GIẢ LẬP theo cấu trúc trang thật
// (tên/số liệu không phải dữ liệu thật).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRobots, isAllowed } from './robots.ts';
import { PoliteFetcher, AccessBarrier, resetFetcherState } from './fetcher.ts';
import {
  parseMtqgIndicator, listMtqgIndicatorCodes, parseVnNumber, parseVnDate, parseInvestVietnamZones, pairZoneTranslations,
  classifyIndustrialTitle, cleanZoneTitle, zoneCoreKey, parseWikidataBindings, parseOverpass, parseWikidataLabel, parseWikidataItemStatements,
} from './parsers.ts';
import { isDue, backoffHours } from './runner.ts';

test('robots.txt: nhóm theo UA, luật dài nhất thắng, Allow thắng khi bằng nhau, wildcard', () => {
  const txt = `
User-agent: BadBot
Disallow: /

User-agent: *
Disallow: /Admin/
Disallow: /*print*.html$
Allow: /Admin/public
Crawl-delay: 5
`;
  const r = parseRobots(txt, 'VietnamMapDataSync/0.2');
  assert.equal(r.crawlDelaySec, 5);
  assert.ok(isAllowed(r, '/vi/kcn.pl.html'));
  assert.ok(!isAllowed(r, '/Admin/login'));
  assert.ok(isAllowed(r, '/Admin/public/x'));
  assert.ok(!isAllowed(r, '/vi/print-page.html'));
  assert.ok(isAllowed(r, '/vi/print-page.html?x=1'), '$ neo cuối chuỗi');
  const bad = parseRobots(txt, 'BadBot/1.0');
  assert.ok(!isAllowed(bad, '/anything'));
  assert.ok(isAllowed(parseRobots('User-agent: *\nDisallow:\n', 'x'), '/a'), 'Disallow rỗng = cho phép');
  assert.ok(!isAllowed(parseRobots('User-agent: *\nDisallow: /sparql\n', 'x'), '/sparql?query=1'));
});

function fakeFetch(routes: Record<string, (init?: RequestInit) => Response | Promise<Response>>): typeof fetch {
  return (async (input: any, init?: RequestInit) => {
    const url = String(input);
    const h = routes[url];
    if (!h) return new Response('not found', { status: 404 });
    return h(init);
  }) as typeof fetch;
}
const noSleep = async () => {};

test('fetcher: robots cấm → AccessBarrier, không gọi URL', async () => {
  resetFetcherState();
  let called = false;
  const f = new PoliteFetcher({
    adapter: 't', sleep: noSleep,
    fetchImpl: fakeFetch({
      'https://a.example/robots.txt': () => new Response('User-agent: *\nDisallow: /private'),
      'https://a.example/private/x': () => { called = true; return new Response('secret'); },
    }),
  });
  await assert.rejects(f.fetch('https://a.example/private/x'), (e: any) => e instanceof AccessBarrier && e.kind === 'robots');
  assert.equal(called, false);
});

test('fetcher: robots.txt lỗi 5xx → coi như cấm; 404 → cho phép', async () => {
  resetFetcherState();
  const f = new PoliteFetcher({
    adapter: 't', sleep: noSleep, maxRetries: 0,
    fetchImpl: fakeFetch({
      'https://down.example/robots.txt': () => new Response('', { status: 502 }),
      'https://open.example/data': () => new Response('ok', { headers: { etag: '"v1"' } }),
    }),
  });
  await assert.rejects(f.fetch('https://down.example/data'), (e: any) => e instanceof AccessBarrier && e.kind === 'robots');
  const r = await f.fetch('https://open.example/data');
  assert.equal(r.text, 'ok');
  assert.equal(r.etag, '"v1"');
});

test('fetcher: 403 là rào cản (không thử lại); 503 thử lại rồi thành công; 304 không tải lại', async () => {
  resetFetcherState();
  let n503 = 0, n403 = 0;
  const f = new PoliteFetcher({
    adapter: 't', sleep: noSleep,
    fetchImpl: fakeFetch({
      'https://b.example/deny': () => { n403++; return new Response('', { status: 403 }); },
      'https://b.example/flaky': () => (++n503 < 3 ? new Response('', { status: 503 }) : new Response('fine')),
      'https://b.example/cached': (init) => new Response(null, { status: (init?.headers as any)['if-none-match'] === '"e1"' ? 304 : 200 }),
    }),
  });
  await assert.rejects(f.fetch('https://b.example/deny'), (e: any) => e instanceof AccessBarrier && e.httpStatus === 403);
  assert.equal(n403, 1);
  assert.equal((await f.fetch('https://b.example/flaky')).text, 'fine');
  assert.equal(n503, 3);
  const c = await f.fetch('https://b.example/cached', { cache: { etag: '"e1"' } });
  assert.ok(c.notModified);
});

test('số và ngày kiểu Việt Nam', () => {
  assert.deepEqual(parseVnNumber('9.324 chủ thể'), { value: 9324, unit: 'chủ thể' });
  assert.deepEqual(parseVnNumber('85,3%'), { value: 85.3, unit: '%' });
  assert.equal(parseVnNumber('Theo dõi'), null);
  assert.equal(parseVnDate('cập nhật đến 17/11/2026'), '2026-11-17');
  assert.equal(parseVnDate('31/02/2026'), null);
});

const MTQG_SAMPLE = `<title>OCOP-99 Chỉ tiêu TEST</title>
<select><option value="/chi-tieu/OCOP-99" data-ma="OCOP-99">x</option><option value="/chi-tieu/OCOP-98">y</option><option value="/chi-tieu/NTM-01">z</option></select>
<h1 class="h"><code class="ctt-ma">OCOP-99</code> Chỉ tiêu TEST (tổng)</h1>
<span>Số liệu cập nhật đến 01/10/2026</span>
<div class="lv-nb"><span class="lv-nb__ten">Cả nước</span><b class="lv-nb__so num js-count">1.234 chủ thể</b><span class="lv-nb__ky">Năm 2026 · 3/3 tỉnh có số</span></div>
<ol class="ctt-ds"><li class="ctt-dong" data-hang="1" data-ma="01" data-ten="H&#224; Nội"><span class="ctt-dong__hang">1</span><a class="ctt-dong__ten" href="/x">Th&#224;nh phố H&#224; Nội</a><b class="ctt-dong__so num js-count">1.000 chủ thể</b></li>
<li class="ctt-dong" data-hang="2" data-ma="99" data-ten="Tỉnh Cũ"><a class="ctt-dong__ten" href="/y">Tỉnh Cũ</a><b class="ctt-dong__so num">234 chủ thể</b></li>
<li class="ctt-dong" data-hang="3" data-ma="98" data-ten="Chưa Số"><a class="ctt-dong__ten" href="/z">Tỉnh Chưa Số</a><b class="ctt-dong__so num">Chưa có số</b></li></ol>`;

test('mtqg: đọc chỉ tiêu, toàn quốc, từng tỉnh; bỏ dòng không có số', () => {
  const r = parseMtqgIndicator(MTQG_SAMPLE)!;
  assert.equal(r.code, 'OCOP-99');
  assert.equal(r.name, 'Chỉ tiêu TEST (tổng)');
  assert.equal(r.asOf, '2026-10-01');
  assert.equal(r.period, '2026');
  assert.deepEqual(r.national, { value: 1234, unit: 'chủ thể' });
  assert.equal(r.provinces.length, 2);
  assert.deepEqual(r.provinces[0], { sourceCode: '01', name: 'Hà Nội', label: 'Thành phố Hà Nội', value: 1000, unit: 'chủ thể' });
  assert.deepEqual(listMtqgIndicatorCodes(MTQG_SAMPLE, 'OCOP-'), ['OCOP-98', 'OCOP-99']);
  assert.equal(parseMtqgIndicator('<html>trang khác</html>'), null);
});

const IV = (list: unknown[]) => JSON.stringify({ d: JSON.stringify(list) });

test('investvietnam: toạ độ 0/ngoài VN bị bỏ, tách tỉnh từ đường dẫn, ghép bản tiếng Anh duy nhất', () => {
  const vi = parseInvestVietnamZones(IV([
    { id: '1', title: 'KCN Test Một', lat: '21.1', lng: '105.9', link: '/vi/kcn.pd/bac-ninh---kcn-test-mot.html' },
    { id: '2', title: 'Cụm công nghiệp Test Hai', lat: '0', lng: '0', link: '/vi/kcn.pd/cum-cong-nghiep-test-hai.html' },
    { id: '3', title: 'KCN Test Ba', lat: '13.7', lng: '100.5', link: '/vi/kcn.pd/lao-cai---kcn-test-ba.html' },
    { id: '4', title: 'KCN Trùng', lat: '0', lng: '0', link: '/vi/kcn.pd/lao-cai---kcn-trung.html' },
    { id: '5', title: 'KCN Trùng', lat: '0', lng: '0', link: '/vi/kcn.pd/lao-cai---kcn-trung.html' },
  ]));
  assert.equal(vi[0]!.lat, 21.1);
  assert.equal(vi[0]!.provinceSlug, 'bac-ninh');
  assert.equal(vi[1]!.lat, null);
  assert.equal(vi[1]!.provinceSlug, null);
  assert.equal(vi[2]!.lat, null, 'Bangkok không phải Việt Nam');
  const en = parseInvestVietnamZones(IV([
    { id: '101', title: 'TEST MOT IZ', lat: '0', lng: '0', link: '/en/industrial-zones.pd/bắc-ninh---test-mot-iz.html' },
    { id: '104', title: 'TRUNG IZ', lat: '0', lng: '0', link: '/en/industrial-zones.pd/lào-cai---trung-iz.html' },
  ]));
  const pairs = pairZoneTranslations(vi, en);
  assert.equal(pairs.get('1')?.title, 'TEST MOT IZ');
  assert.equal(pairs.has('4'), false, 'hai bản vi trùng tên → không ghép');
});

test('phân loại khu theo tiêu đề; làm sạch tiêu đề; lõi tên', () => {
  assert.equal(classifyIndustrialTitle('Cụm công nghiệp A').kind, 'industrial_clusters');
  assert.deepEqual(classifyIndustrialTitle('KCX Tân Thuận'), { kind: 'industrial_parks', park_type: 'export_processing_zone' });
  assert.deepEqual(classifyIndustrialTitle('Thông tin chung về Khu kinh tế B'), { kind: 'industrial_parks', park_type: 'economic_zone' });
  assert.deepEqual(classifyIndustrialTitle('Long Khánh'), { kind: 'industrial_parks', park_type: 'other' });
  assert.equal(cleanZoneTitle('Thông tin chung khu công nghiệp C'), 'Khu công nghiệp C');
  assert.equal(zoneCoreKey('KCN Đại Kim'), zoneCoreKey('Dai Kim Industrial Zone'));
});

test('wikidata: gom theo QID, ưu tiên zh-cn; overpass: tâm vùng', () => {
  const w = parseWikidataBindings(JSON.stringify({ results: { bindings: [
    { item: { value: 'http://www.wikidata.org/entity/Q1' }, vi: { value: 'Tỉnh A' }, zh: { value: '甲省(繁)' } },
    { item: { value: 'http://www.wikidata.org/entity/Q1' }, zh_cn: { value: '甲省' }, ja: { value: 'A省' } },
    { item: { value: 'bad' }, vi: { value: 'x' } },
  ] } }));
  assert.equal(w.length, 1);
  assert.deepEqual(w[0]!.labels, { vi: 'Tỉnh A', zh: '甲省', ja: 'A省' });
  const o = parseOverpass(JSON.stringify({ elements: [{ type: 'way', id: 7, center: { lat: 21, lon: 105 }, tags: { name: 'KCN X', 'name:en': 'X IP' } }, { type: 'node', id: 8 }] }));
  assert.deepEqual(o, [{ key: 'way/7', name: 'KCN X', tags: { name: 'KCN X', 'name:en': 'X IP' }, lat: 21, lng: 105 }]);
});

test('wikidata HTML: nhãn đúng ngôn ngữ, bỏ hàng mul/rỗng; P150 kèm hạng và bổ nghĩa', async () => {
  const row = (rowLang: string, labLang: string, text: string, empty = false) =>
    `<tr class="wikibase-entitytermsforlanguageview wikibase-entitytermsforlanguageview-${rowLang}" > <th>x</th> <td class="wikibase-entitytermsforlanguageview-label"><div class="wikibase-labelview${empty ? ' wb-empty' : ' '}" dir="ltr" lang="${labLang}"><div class="wikibase-labelview-container"><span class="wikibase-labelview-text">${text}</span></div></div></td></tr>`;
  const html = row('mul', 'ja', 'ラベルは設定されていません', true) + row('ja', 'ja', 'テスト省') + row('en', 'en', 'Test &amp; Province');
  assert.equal(parseWikidataLabel(html, 'ja'), 'テスト省');
  assert.equal(parseWikidataLabel(html, 'en'), 'Test & Province');
  assert.equal(parseWikidataLabel(html, 'mul'), null);
  assert.equal(parseWikidataLabel(html, 'ko'), null);
  assert.equal(parseWikidataLabel(row('ko', 'ko', '레이블 없음', true), 'ko'), null);

  const st = (id: string, rank: string, qid: string, label: string, quals = '') =>
    `<div id="q881-${id}" class="wikibase-statementview wikibase-statement-q881-${id} wb-${rank}"><div class="wikibase-statementview-mainsnak"><a title="${qid}" href="/wiki/${qid}">${label}</a></div><div class="wikibase-statementview-qualifiers">${quals}</div><div class="wikibase-statementview-references-container"><a href="/wiki/Property:P854">ref</a></div></div>`;
  const page = `<div class="wikibase-statementgroupview" id="P36">${st('a', 'normal', 'Q9', 'Thủ đô')}</div>`
    + `<div class="wikibase-statementgroupview" id="P150">${st('b', 'normal', 'Q1', 'Tỉnh A')}${st('c', 'deprecated', 'Q2', 'Tỉnh B')}${st('d', 'normal', 'Q3', 'Tỉnh C', '<a href="/wiki/Property:P582">end time</a>')}</div>`
    + `<div class="wikibase-statementgroupview" id="P163">${st('e', 'normal', 'Q8', 'Cờ')}</div>`;
  const vals = parseWikidataItemStatements(page, 'P150');
  assert.deepEqual(vals.map((v) => [v.qid, v.rank, v.qualifiers]), [['Q1', 'normal', []], ['Q2', 'deprecated', []], ['Q3', 'normal', ['P582']]]);
  const { currentSubdivisions } = await import('./adapters/wikidata.ts');
  assert.deepEqual(currentSubdivisions(page), ['Q1']);
});

test('lịch chạy: đến hạn theo chu kỳ; giãn cách khi lỗi liên tiếp', () => {
  const now = new Date('2026-12-05T12:00:00Z');
  assert.ok(isDue({ last_success_at: null, consecutive_failures: 0 }, 24, now));
  assert.ok(!isDue({ last_success_at: new Date('2026-12-05T00:00:00Z'), consecutive_failures: 0 }, 24, now));
  assert.ok(isDue({ last_success_at: new Date('2026-12-04T11:00:00Z'), consecutive_failures: 0 }, 24, now));
  assert.deepEqual([0, 1, 2, 3, 6, 10].map(backoffHours), [0, 1, 2, 4, 24, 24]);
});

test('world bank: bỏ năm rỗng, đúng mã và quốc gia, tối đa 6 năm mới nhất', async () => {
  const { parseWorldBank } = await import('./adapters/worldbank.ts');
  const row = (date: string, value: number | null, id = 'X.TEST', iso = 'VNM') => ({ indicator: { id, value: 'Test indicator' }, countryiso3code: iso, date, value });
  const body = JSON.stringify([{ page: 1 }, [row('2026', null), ...[2025, 2024, 2023, 2022, 2021, 2020, 2019].map((y) => row(String(y), y)), row('2025', 1, 'OTHER'), row('2025', 1, 'X.TEST', 'THA')]]);
  const pts = parseWorldBank(body, 'X.TEST');
  assert.deepEqual(pts.map((p) => p.year), [2025, 2024, 2023, 2022, 2021, 2020]);
  assert.equal(pts[0]!.value, 2025);
  assert.throws(() => parseWorldBank(JSON.stringify([{ message: [{ value: 'Invalid value' }] }]), 'X.TEST'), /Invalid value/);
});
