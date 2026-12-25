import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { createApp } from './app.ts';

const ADMIN = 'token-quan-tri-dai', app = createApp({ db: ':memory:', adminToken: ADMIN });
let base = '';
before(() => new Promise<void>((ok) => app.listen(0, () => { base = `http://localhost:${(app.address() as AddressInfo).port}`; ok(); })));
after(() => { app.close(); });
const jpeg = Buffer.from([0xff, 0xd8, 1, 2]).toString('base64');
const make = (x = {}) => ({ id: randomUUID(), placeId: 'q1', placeName: 'Quán thử', role: 'tourist', stars: 4, dish: 'Phở', text: 'Ngon', photos: [], ...x });
const post = (b: unknown, token?: string) => fetch(`${base}/reviews`, { method: 'POST', body: JSON.stringify(b), headers: token ? { authorization: `Bearer ${token}` } : {} });
const list = async (p: string) => (await (await fetch(`${base}/reviews?place=${p}`)).json()).reviews;

test('gửi, đọc lại, gửi trùng không nhân đôi, ảnh và tổng hợp', async () => {
  const r = make({ photos: [jpeg], onSite: true });
  assert.equal((await post(r)).status, 201);
  assert.equal((await post(r)).status, 200);
  await post(make({ stars: 2 }));
  const l = await list('q1');
  assert.equal(l.length, 2);
  assert.ok(l[0].createdAt >= l[1].createdAt, 'mới nhất đứng đầu');
  assert.deepEqual([l[1].photos, l[1].onSite], [1, true]);
  assert.equal((await fetch(`${base}/reviews/${r.id}/photos/0`)).headers.get('content-type'), 'image/jpeg');
  const s = (await (await fetch(`${base}/summary`)).json()).places[0];
  assert.deepEqual([s.id, s.n, s.avg, s.dish], ['q1', 2, 3, 'Phở']);
});

test('từ chối dữ liệu sai và người tự nhận là reviewer', async () => {
  assert.equal((await post(make({ stars: 6 }))).status, 400);
  assert.equal((await post(make({ photos: ['PHN2Zz4='] }))).status, 400);
  assert.equal((await post(make({ role: 'reviewer' }))).status, 403);
  assert.equal((await post(make({ role: 'reviewer', placeId: 'q2' }), ADMIN)).status, 201);
  assert.equal((await fetch(`${base}/reviews`, { method: 'POST', body: '{' })).status, 400);
});

test('chỉ quản trị xoá được; quá 10 lượt mỗi giờ thì chặn', async () => {
  const id = (await list('q2'))[0].id;
  assert.equal((await fetch(`${base}/reviews/${id}`, { method: 'DELETE' })).status, 401);
  assert.equal((await fetch(`${base}/reviews/${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${ADMIN}` } })).status, 200);
  assert.equal((await list('q2')).length, 0);
  let last = 0;
  for (let i = 0; i < 11; i++) last = (await post(make({ placeId: 'q3' }))).status;
  assert.equal(last, 429);
});
