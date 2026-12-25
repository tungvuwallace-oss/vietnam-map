import type { TravelMode } from '@vnmap/core';
import { parseGraph, Router, type GraphData, type LL } from './graph';

const graphs = new Map<string, GraphData>();
let last: { key: string; router: Router } | null = null;

self.onmessage = (e: MessageEvent) => {
  const m = e.data as { id: number; graphs?: Array<[string, ArrayBuffer]>; use: string[]; from: LL; to: LL; mode: TravelMode };
  try {
    for (const [k, b] of m.graphs ?? []) graphs.set(k, parseGraph(b));
    const key = m.use.join();
    if (last?.key !== key) last = { key, router: new Router(m.use.map((k) => graphs.get(k)!)) };
    self.postMessage({ id: m.id, route: last.router.route(m.from, m.to, m.mode) });
  } catch (err) {
    self.postMessage({ id: m.id, error: String(err) });
  }
};
