import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { dishOf } from './dish.ts';
import { arrange, type Review, type Role, type Sort } from './reviews.ts';
import { parseYouTube, placeNote, searchFood, type Food, type Pick } from './food.ts';
import { distM, nearestOnLine, parseGraph, Router, type GraphData, type LL } from './graph.ts';

const file = (n: string) => gunzipSync(readFileSync(new URL(`../../public/packs/${n}`, import.meta.url)));
const pack = (id: string) => { const b = file(`${id}.graph.gz`); return parseGraph(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer); };

/** Lưới nhỏ: nút theo mét quanh (106.7, 10.77), cạnh [a, b, quyền, lớp]. */
function tiny(nodes: LL[], edges: Array<[number, number, number, number]>, bans: number[] = []): GraphData {
  const xy = Int32Array.from(nodes.flatMap(([x, y]) => [106_700_000 + x * 9, 10_770_000 + y * 9]));
  const at = (i: number): LL => [xy[i * 2]! / 1e6, xy[i * 2 + 1]! / 1e6];
  return {
    n: nodes.length, m: edges.length, xy, a: Uint32Array.from(edges, (e) => e[0]), b: Uint32Array.from(edges, (e) => e[1]),
    name: Uint32Array.from(edges, (_, i) => i), geo: new Uint32Array(edges.length + 1), len: Float32Array.from(edges, (e) => distM(...at(e[0]), ...at(e[1]))),
    bans: Uint32Array.from(bans), cls: Uint8Array.from(edges, (e) => e[3]), acc: Uint8Array.from(edges, (e) => e[2]), speed: new Uint8Array(edges.length), blob: new Uint8Array(0), names: edges.map((_, i) => `Đường ${i}`),
  };
}
const pt = (x: number, y: number): LL => [106.7 + x * 9e-6, 10.77 + y * 9e-6];
const ALL = 127, FWD = 1 | 4 | 16 | 64;
//  3 ─ 2
//  │   │      0→1 là đường thẳng, 1-2-3-0 là đường vòng
//  0 ─ 1
const square: LL[] = [[0, 0], [1000, 0], [1000, 1000], [0, 1000]];

test('đường một chiều: đi ngược phải vòng, đi bộ thì không', () => {
  const r = new Router([tiny(square, [[0, 1, FWD, 6], [1, 2, ALL, 6], [2, 3, ALL, 6], [3, 0, ALL, 6]])]);
  assert.ok(Math.abs(r.route(pt(100, 5), pt(900, 5), 'motorbike')!.distanceKm - 0.8) < 0.02);
  assert.ok(r.route(pt(900, 5), pt(100, 5), 'motorbike')!.distanceKm > 3);
  assert.ok(r.route(pt(900, 5), pt(100, 5), 'foot')!.distanceKm < 0.81);
});

test('xe máy không vào cao tốc, ô tô thì có', () => {
  const r = new Router([tiny(square, [[0, 1, 3, 0], [1, 2, ALL, 6], [2, 3, ALL, 6], [3, 0, ALL, 6]])]);
  const a = pt(0, 500), b = pt(1000, 500);
  assert.ok(Math.abs(r.route(a, b, 'car')!.distanceKm - 2) < 0.02);
  const m = r.route(a, b, 'motorbike')!;
  assert.ok(m.geometry.every(([, y]) => y > 10.774), 'xe máy phải đi phía trên');
});

test('cấm rẽ: tuyến phải tránh', () => {
  const e: Array<[number, number, number, number]> = [[0, 1, ALL, 6], [1, 2, ALL, 6], [2, 3, ALL, 6], [3, 0, ALL, 6]];
  const a = pt(700, 0), b = pt(1000, 300);
  assert.ok(new Router([tiny(square, e)]).route(a, b, 'motorbike')!.distanceKm < 0.7);
  assert.ok(new Router([tiny(square, e, [0, 2])]).route(a, b, 'motorbike')!.distanceKm > 3);
});

test('câu chỉ dẫn: rẽ trái, rẽ phải đúng phía', () => {
  const r = new Router([tiny([[0, 0], [1000, 0], [1000, 1000], [1000, -1000]], [[0, 1, ALL, 6], [1, 2, ALL, 6], [1, 3, ALL, 6]])]);
  assert.match(r.route(pt(100, 0), pt(1000, 900), 'car')!.steps[1]!.text, /^Rẽ trái vào Đường 1/);
  assert.match(r.route(pt(100, 0), pt(1000, -900), 'car')!.steps[1]!.text, /^Rẽ phải vào Đường 2/);
});

test('không có đường nối thì trả về null', () => {
  const r = new Router([tiny([[0, 0], [100, 0], [9000, 0], [9100, 0]], [[0, 1, ALL, 6], [2, 3, ALL, 6]])]);
  assert.equal(r.route(pt(50, 0), pt(9050, 0), 'car'), null);
});

const BEN_THANH: LL = [106.6981, 10.7725], TAN_SON_NHAT: LL = [106.664, 10.813], HO_GUOM: LL = [105.8525, 21.0287];
test('dữ liệu thật: Bến Thành → Tân Sơn Nhất, tuyến liền mạch và tổng khớp', () => {
  const r = new Router([pack('hcm')]).route(BEN_THANH, TAN_SON_NHAT, 'motorbike')!;
  assert.ok(r.distanceKm > 6 && r.distanceKm < 9, `${r.distanceKm}`);
  let g = 0;
  r.geometry.forEach((p, i) => { if (i) g += distM(...r.geometry[i - 1]!, ...p); });
  assert.ok(Math.abs(g / 1000 - r.distanceKm) < 0.05, `hình ${g / 1000}, tổng ${r.distanceKm}`);
  assert.ok(Math.abs(r.steps.reduce((s, x) => s + x.distanceKm, 0) - r.distanceKm) < 0.01);
  assert.ok(nearestOnLine(TAN_SON_NHAT, r.geometry).d < 100);
});

test('dữ liệu thật: TP.HCM → Hà Nội nối qua trục quốc gia', () => {
  const r = new Router([pack('vn'), pack('hcm'), pack('hanoi')]).route(BEN_THANH, HO_GUOM, 'car')!;
  assert.ok(r.distanceKm > 1500 && r.distanceKm < 1800, `${r.distanceKm}`);
  assert.ok(r.endGapM < 200); // toạ độ nằm giữa hồ
});

const food = (name: string, address = '', lng = 106.7): Food => ({ id: name, name, address, lng, lat: 10.77, group: 'quan', dish: '', pack: 'hcm', key: name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase() });
test('tìm không dấu, ưu tiên khớp tên', () => {
  const l = [food('Phở Hoà Pasteur', '260C Pasteur'), food('Bún Bò Đông Ba'), food('Cơm Tấm Phở Mai')];
  assert.equal(searchFood(l, 'pho hoa', pos)[0]!.name, 'Phở Hoà Pasteur');
  assert.equal(searchFood(l, 'dong ba', pos)[0]!.name, 'Bún Bò Đông Ba');
  assert.equal(searchFood(l, 'zzz', pos).length, 0);
});
const pos = { lng: 106.7, lat: 10.77 };

test('đọc link YouTube', () => {
  assert.deepEqual(parseYouTube('https://www.youtube.com/watch?v=abcdefghijk&t=1m5s'), { videoId: 'abcdefghijk', startS: 65 });
  assert.deepEqual(parseYouTube('https://youtu.be/abcdefghijk?t=90'), { videoId: 'abcdefghijk', startS: 90 });
  assert.deepEqual(parseYouTube('https://youtube.com/shorts/abcdefghijk'), { videoId: 'abcdefghijk' });
  assert.equal(parseYouTube('https://example.com/watch?v=abcdefghijk'), null);
  assert.equal(parseYouTube('abc'), null);
});

test('món đặc trưng lấy từ tên quán, không đoán', () => {
  for (const [n, d] of [['Phở Hòa Pasteur', 'Phở'], ['Bun Bo Hue Ut Hung', 'Bún bò Huế'], ['Cơm Tấm Ba Ghiền', 'Cơm tấm'], ['Mỳ Quảng Bà Mua', 'Mì Quảng'], ['Trung Nguyên E-Coffee', 'Cà phê'],
    ['Phố Đình Thảo Điền', ''], ['Nhà hàng Tuấn & Tú', ''], ['Lau 5 Ngon', ''], ['Quán Ốc Đào', 'Ốc']] as const) assert.equal(dishOf(n), d, n);
});

test('xếp đánh giá: mới nhất đứng đầu, cao nhất, thấp nhất, lọc theo người viết', () => {
  const r = (id: string, stars: number | null, createdAt: string, role: Role = 'tourist', photos: string[] = []): Review => ({ id, stars, createdAt, role, photos, placeId: 'q', placeName: 'q', author: '', dish: '', text: '', onSite: false });
  const l = [r('a', 5, '2026-01-01'), r('b', 1, '2026-03-01', 'local', ['x']), r('c', null, '2026-02-01', 'reviewer'), r('d', 3, '2026-04-01')];
  const ids = (s: Sort, w: Role | null = null) => arrange(l, s, w).map((x) => x.id).join('');
  assert.deepEqual([ids('new'), ids('high'), ids('low'), ids('photo'), ids('new', 'local')], ['dbca', 'adbc', 'bdac', 'b', 'b']);
});

test('quán trong video: kết quả soát vị trí đủ căn cứ và app nói đúng mức', () => {
  const { items } = JSON.parse(readFileSync(new URL('../../public/picks.json', import.meta.url), 'utf8')) as { items: Pick[] };
  assert.equal(new Set(items.map((p) => p.id)).size, items.length);
  for (const p of items) {
    assert.ok(p.audit, p.name);
    assert.ok(p.audit.status === 'ok' ? p.audit.sources?.length : p.audit.note, p.name);
    if (p.audit.movedM) assert.ok(p.audit.coordFrom, p.name);
    if (!p.checked) assert.match(placeNote(p)!, /Chưa đối chiếu với video|chưa chắc/);
  }
  assert.equal(placeNote({ ...items[0]!, checked: true }), null);
  const minhPhat = items.find((p) => p.name.includes('Minh Phát'))!; // quán ở Quận 5, từng bị ghim nhầm sang Bình Thạnh
  assert.ok(distM(minhPhat.lng, minhPhat.lat, 106.6767, 10.755) < 100);
});
