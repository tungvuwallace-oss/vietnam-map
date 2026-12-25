import type { Pick } from './food';

/** Dữ liệu cá nhân, chỉ nằm trên máy người dùng. */
export interface Saved { id: string; name: string; address: string; lng: number; lat: number }

function read<T>(k: string, d: T): T {
  try { return JSON.parse(localStorage.getItem(k) ?? '') as T; } catch { return d; }
}
function write(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* chế độ riêng tư: bỏ qua */ } }

export const store = {
  favs: () => read<Saved[]>('food.favs', []),
  setFavs: (v: Saved[]) => write('food.favs', v),
  mine: () => read<Pick[]>('food.mine', []),
  setMine: (v: Pick[]) => write('food.mine', v),
};
