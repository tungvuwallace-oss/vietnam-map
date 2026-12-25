import type { TravelMode } from '@vnmap/core';
import type { LL, Route } from './graph';
import { inPack, readFile, type Pack } from './packs';

let worker: Worker | null = null, seq = 0;
const sent = new Set<string>();
const waiting = new Map<number, { ok: (r: Route | null) => void; fail: (e: Error) => void }>();

async function ask(packs: Pack[], from: LL, to: LL, mode: TravelMode): Promise<Route | null> {
  if (!worker) {
    worker = new Worker(new URL('./route.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const w = waiting.get(e.data.id); waiting.delete(e.data.id);
      if (e.data.error) w?.fail(new Error(e.data.error)); else w?.ok(e.data.route);
    };
  }
  const need = packs.filter((p) => !sent.has(p.id));
  const graphs = await Promise.all(need.map(async (p) => [p.id, await readFile(`${p.id}.graph.gz`)] as [string, ArrayBuffer])).catch(() => {
    throw new Error(`Chưa có dữ liệu đường của ${need.map((p) => p.name).join(', ')} trên máy. Hãy tải khu vực này khi có mạng.`);
  });
  need.forEach((p) => sent.add(p.id));
  const id = ++seq;
  return new Promise((ok, fail) => {
    waiting.set(id, { ok, fail });
    worker!.postMessage({ id, graphs, use: packs.map((p) => p.id), from, to, mode }, graphs.map((g) => g[1]));
  });
}

/** Tìm đường bằng các gói phủ điểm đầu và điểm cuối, nối với nhau qua trục đường toàn quốc. */
export async function findRoute(packs: Pack[], from: LL, to: LL, mode: TravelMode): Promise<Route> {
  const cities = packs.filter((p) => !p.national), nat = packs.filter((p) => p.national);
  const a = cities.find((p) => inPack(p, ...from) && inPack(p, ...to));
  if (a) {
    const r = await ask([a], from, to, mode);
    if (r) return r;
  }
  const ends = cities.filter((p) => inPack(p, ...from) || inPack(p, ...to));
  const r = await ask([...nat, ...ends], from, to, mode);
  if (!r) throw new Error('Không tìm được đường nối hai điểm này bằng phương tiện đã chọn.');
  return r;
}
