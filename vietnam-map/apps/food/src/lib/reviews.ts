// Đánh giá: lưu trên máy trước (viết được khi mất mạng), có máy chủ thì gửi lên và lấy đánh giá của người khác về.
import type { Pick } from './food';

export type Role = 'tourist' | 'local' | 'reviewer';
export const ROLES: Record<Role, string> = { tourist: 'Khách du lịch', local: 'Người địa phương', reviewer: 'Reviewer' };
export interface Review {
  id: string; placeId: string; placeName: string; role: Role; author: string; stars: number | null; dish: string; text: string;
  onSite: boolean; createdAt: string; photos: string[]; mine?: boolean; pending?: boolean; video?: { id: string; startS: number };
}
export interface Draft { placeId: string; placeName: string; role: 'tourist' | 'local'; author: string; stars: number; dish: string; text: string; onSite: boolean; photos: Blob[] }
export interface Summary { n: number; avg: number; dish: string; last: string }
interface Row extends Omit<Review, 'photos'> { photos: Blob[]; sent: boolean }

const API = (import.meta.env?.VITE_REVIEWS_URL ?? '').replace(/\/$/, '');
export const shared = !!API;

let dbp: Promise<IDBDatabase> | null = null;
const db = () => (dbp ??= new Promise((ok, fail) => {
  const r = indexedDB.open('food-reviews', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('mine', { keyPath: 'id' }).createIndex('place', 'placeId'); r.result.createObjectStore('cache'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error);
}));
const run = async <T>(store: string, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const t = (await db()).transaction(store, mode), q = f(t.objectStore(store));
  return new Promise((ok, fail) => { t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => fail(t.error); });
};
const mine = () => run<Row[]>('mine', 'readonly', (s) => s.getAll());

/** Lấy từ máy chủ; mất mạng thì dùng bản đã xem lần trước. */
async function get<T>(path: string, empty: T): Promise<T> {
  if (!API) return empty;
  try {
    const r = await fetch(API + path, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(String(r.status));
    const v = (await r.json()) as T;
    run('cache', 'readwrite', (s) => s.put(v, path)).catch(() => {});
    return v;
  } catch { return ((await run<T | undefined>('cache', 'readonly', (s) => s.get(path)).catch(() => undefined)) ?? empty); }
}

/** Video của kênh là đánh giá của reviewer: có link và ngày đăng, không có điểm vì video không chấm điểm. */
export const videoReviews = (p: Pick, channel: string): Review[] => (p.videos ?? []).map((v) => ({
  id: `${p.id}-${v.videoId}`, placeId: p.id, placeName: p.name, role: 'reviewer', author: channel, stars: null, dish: '', text: v.videoTitle,
  onSite: false, createdAt: v.published ? `${v.published}T00:00:00Z` : '', photos: [`https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`], video: { id: v.videoId, startS: v.startS ?? 0 },
}));

export async function placeReviews(placeId: string): Promise<Review[]> {
  const [own, net] = await Promise.all([mine().catch(() => []), get<{ reviews: Array<Omit<Review, 'photos'> & { photos: number }> }>(`/reviews?place=${encodeURIComponent(placeId)}`, { reviews: [] })]);
  const here = own.filter((r) => r.placeId === placeId), ids = new Set(here.map((r) => r.id));
  return [...here.map((r) => ({ ...r, mine: true, pending: shared && !r.sent, photos: r.photos.map((b) => URL.createObjectURL(b)) })),
    ...net.reviews.filter((r) => !ids.has(r.id)).map((r) => ({ ...r, photos: Array.from({ length: r.photos }, (_, i) => `${API}/reviews/${r.id}/photos/${i}`) }))];
}

export async function summaries(): Promise<Record<string, Summary>> {
  const [own, net] = await Promise.all([mine().catch(() => []), get<{ places: Array<Summary & { id: string }> }>('/summary', { places: [] })]);
  const out: Record<string, Summary> = Object.fromEntries(net.places.map((p) => [p.id, p]));
  for (const r of own) {
    if (r.sent && out[r.placeId]) continue; // đã được máy chủ tính
    const o = out[r.placeId] ?? { n: 0, avg: 0, dish: '', last: '' };
    out[r.placeId] = { n: o.n + 1, avg: Math.round(((o.avg * o.n + r.stars!) / (o.n + 1)) * 10) / 10, dish: o.dish || r.dish, last: r.createdAt > o.last ? r.createdAt : o.last };
  }
  return out;
}

export async function saveReview(d: Draft): Promise<void> {
  const row: Row = { ...d, id: crypto.randomUUID(), createdAt: new Date().toISOString(), sent: false };
  await run('mine', 'readwrite', (s) => s.put(row));
  await sync();
}
export const removeMine = (id: string) => run('mine', 'readwrite', (s) => s.delete(id));
export async function report(id: string): Promise<void> {
  const r = await fetch(`${API}/reviews/${id}/report`, { method: 'POST' });
  if (!r.ok) throw new Error((await r.json()).error);
}

const b64 = async (b: Blob) => { const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
let syncing: Promise<void> | null = null;
/** Gửi các đánh giá còn chờ. Gửi trùng không sao vì máy chủ nhận theo mã. */
export function sync(): Promise<void> {
  if (!API || !navigator.onLine) return Promise.resolve();
  return (syncing ??= (async () => {
    for (const r of await mine()) {
      if (r.sent) continue;
      const res = await fetch(`${API}/reviews`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...r, photos: await Promise.all(r.photos.map(b64)) }) });
      if (!res.ok) break;
      await run('mine', 'readwrite', (s) => s.put({ ...r, sent: true }));
    }
  })().catch(() => {}).finally(() => { syncing = null; }));
}

/** Thu nhỏ ảnh; vẽ lại qua canvas cũng xoá toạ độ GPS và thông tin máy trong ảnh. */
export async function shrink(f: File): Promise<Blob> {
  const img = await createImageBitmap(f), k = Math.min(1, 1280 / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  for (const q of [0.8, 0.6, 0.4]) {
    const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', q));
    if (b && b.size <= 600_000) return b;
  }
  throw new Error('Ảnh quá lớn');
}

export type Sort = 'new' | 'high' | 'low' | 'photo';
/** Mới nhất luôn là thứ tự nền; đánh giá không có điểm nằm sau khi xếp theo điểm. */
export function arrange(list: Review[], sort: Sort, role: Role | null): Review[] {
  const l = list.filter((r) => (!role || r.role === role) && (sort !== 'photo' || (r.photos.length > 0 && !r.video))).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (sort === 'high') l.sort((a, b) => (b.stars ?? -1) - (a.stars ?? -1));
  if (sort === 'low') l.sort((a, b) => (a.stars ?? 9) - (b.stars ?? 9));
  return l;
}
