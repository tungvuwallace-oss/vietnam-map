import { removeDiacritics } from '@vnmap/core';
import { dishOf } from './dish';
import { distM } from './graph';
import { readFile } from './packs';

export const GROUPS = {
  viet: 'Món Việt', quan: 'Quán ăn', haisan: 'Hải sản', nuong: 'Nướng', chay: 'Chay', cafe: 'Cà phê, trà',
  banh: 'Bánh, kem', bar: 'Bia, bar', quocte: 'Món nước ngoài',
} as const;
export type Group = keyof typeof GROUPS;

export interface Food { id: string; name: string; group: Group; dish: string; address: string; lng: number; lat: number; pack: string; key: string }

/** Quán có trong video: tên, địa chỉ, toạ độ phải lấy từ video/mô tả và đã đối chiếu, không điền phỏng đoán. */
export interface Pick {
  id: string; name: string; address: string; lat: number; lng: number;
  videos?: PickVideo[]; note?: string; mine?: boolean;
  checked?: boolean; // vị trí đã được người đối chiếu với video chưa
  matchId?: string; // bản ghi Overture của chính quán này; khác `id` khi bản ghi cũ sai chỗ
  audit?: { at: string; status: 'ok' | 'unsure'; sources?: string[]; note?: string; movedM?: number; coordFrom?: string };
}
export interface PickVideo { videoId: string; videoTitle: string; startS?: number; published?: string }
/** Quán có trong video nhưng chưa xác định được vị trí. */
export interface Unplaced extends PickVideo { name: string }

/** Ghi chú độ tin cậy của vị trí; null khi không cần nhắc. */
export function placeNote(p: Pick): string | null {
  if (p.mine || p.checked) return null;
  const a = p.audit, more = a?.note ? ` ${a.note}` : '';
  if (a?.status === 'ok') return `Địa chỉ khớp với ${a.sources!.join(', ')}. Chưa đối chiếu với video.${more}`;
  if (a) return `Vị trí chưa chắc.${more} Hãy hỏi quán trước khi đi.`;
  return 'Vị trí được ghép theo tên quán trong dữ liệu mở, chưa đối chiếu với video. Hãy xem lại địa chỉ trước khi đi.';
}

export const fold = (s: string) => removeDiacritics(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export async function loadFood(pack: string): Promise<Food[]> {
  const rows = JSON.parse(new TextDecoder().decode(await readFile(`${pack}.food.json.gz`))) as Array<[string, string, Group, string, number, number, number]>;
  return rows.map(([id, name, group, address, lng, lat]) => ({ id, name, group, dish: dishOf(name), address, lng, lat, pack, key: fold(name) }));
}

/** Tìm không dấu theo tên (và địa chỉ), ưu tiên khớp tên rồi tới gần. */
export function searchFood(all: Food[], q: string, near: { lng: number; lat: number }, limit = 30): Food[] {
  const f = fold(q), words = f.split(' ').filter(Boolean);
  if (!words.length) return [];
  const hits: Array<[number, Food]> = [];
  for (const x of all) {
    let s: number;
    if (x.key === f) s = 0;
    else if (x.key.startsWith(f)) s = 1;
    else if (` ${x.key} `.includes(` ${f} `)) s = 2;
    else if (words.every((w) => x.key.includes(w))) s = 4;
    else if (x.dish && fold(x.dish) === f) s = 4;
    else {
      if (words.length < 2) continue;
      const addr = fold(x.address);
      if (!words.every((w) => x.key.includes(w) || addr.includes(w)) || !words.some((w) => x.key.includes(w))) continue;
      s = 5;
    }
    hits.push([s + distM(near.lng, near.lat, x.lng, x.lat) / 3000, x]);
  }
  return hits.sort((a, b) => a[0] - b[0]).slice(0, limit).map((h) => h[1]);
}

/** Lấy mã video từ link YouTube (watch, youtu.be, shorts, live) và mốc thời gian nếu có. */
export function parseYouTube(link: string): { videoId: string; startS?: number } | null {
  let u: URL;
  try { u = new URL(link.trim()); } catch { return null; }
  const host = u.hostname.replace(/^(www|m)\./, '');
  const id = host === 'youtu.be' ? u.pathname.slice(1)
    : host === 'youtube.com' ? (u.searchParams.get('v') ?? u.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1] ?? '') : '';
  if (!/^[\w-]{11}$/.test(id)) return null;
  const t = u.searchParams.get('t')?.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
  const startS = t ? +(t[1] ?? 0) * 3600 + +(t[2] ?? 0) * 60 + +(t[3] ?? 0) : 0;
  return { videoId: id, ...(startS ? { startS } : {}) };
}
