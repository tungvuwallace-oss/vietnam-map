// Bộ chỉ đường chạy ngay trên máy: đọc file .graph của các gói, ghép lại và tìm đường nhanh nhất.
import { viInstruction, type TravelMode } from '@vnmap/core';

export type LL = [number, number]; // [kinh độ, vĩ độ]

export interface Step { text: string; distanceKm: number; durationS: number; at: number } // at: chỉ số điểm trong geometry
export interface Route {
  distanceKm: number;
  durationS: number;
  geometry: LL[];
  steps: Step[];
  ferry: boolean;
  startGapM: number; // khoảng cách từ điểm chọn tới con đường gần nhất có trong dữ liệu
  endGapM: number;
}

export interface GraphData {
  n: number; m: number;
  xy: Int32Array; a: Uint32Array; b: Uint32Array; name: Uint32Array; geo: Uint32Array;
  len: Float32Array; bans: Uint32Array; cls: Uint8Array; acc: Uint8Array; speed: Uint8Array;
  blob: Uint8Array; names: string[];
}

export function parseGraph(buf: ArrayBuffer): GraphData {
  const hl = new DataView(buf).getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
  let o = 4 + hl;
  const take = <T>(C: new (b: ArrayBuffer, o: number, n: number) => T, n: number, size: number): T => {
    const v = new C(buf, o, n); o += n * size; return v;
  };
  const n = h.nodes, m = h.edges;
  const xy = take(Int32Array, n * 2, 4), a = take(Uint32Array, m, 4), b = take(Uint32Array, m, 4), name = take(Uint32Array, m, 4);
  const geo = take(Uint32Array, m + 1, 4), len = take(Float32Array, m, 4), bans = take(Uint32Array, h.bans * 2, 4);
  const cls = take(Uint8Array, m, 1), acc = take(Uint8Array, m, 1), speed = take(Uint8Array, m, 1), blob = take(Uint8Array, h.geom, 1);
  return { n, m, xy, a, b, name, geo, len, bans, cls, acc, speed, blob, names: h.names };
}

//                 mot trun pri sec ter unc res liv ser tra ped foo pat ste cyc unk fer   (km/h, ước tính khi không kẹt xe)
const SPEED: Record<TravelMode, number[]> = {
  car:       [90, 55, 40, 35, 30, 25, 18, 12, 12, 12, 5, 5, 8, 1, 5, 14, 8],
  motorbike: [45, 45, 38, 34, 30, 27, 21, 15, 14, 14, 5, 5, 10, 1, 5, 16, 8],
  bike:      [15, 15, 15, 15, 15, 15, 14, 12, 12, 11, 5, 5, 9, 1, 15, 13, 8],
  foot:      [4.8, 4.8, 4.8, 4.8, 4.8, 4.8, 4.8, 4.8, 4.8, 4.5, 4.8, 4.8, 4.5, 3, 4.8, 4.8, 8],
};
const BITS: Record<TravelMode, [number, number]> = { car: [1, 2], motorbike: [4, 8], bike: [16, 32], foot: [64, 64] };
const VMAX: Record<TravelMode, number> = { car: 110, motorbike: 60, bike: 15, foot: 8 };
const FERRY = 16, CLS = 31, ROUNDABOUT = 64;
const R = 6371000, RAD = Math.PI / 180;

export function distM(x1: number, y1: number, x2: number, y2: number): number {
  const dy = (y2 - y1) * RAD, dx = (x2 - x1) * RAD * Math.cos(((y1 + y2) / 2) * RAD);
  return R * Math.sqrt(dx * dx + dy * dy);
}
const bearing = (x1: number, y1: number, x2: number, y2: number) =>
  Math.atan2((x2 - x1) * Math.cos(y1 * RAD), y2 - y1) / RAD;
const turnAngle = (from: number, to: number) => ((to - from + 540) % 360) - 180; // >0: rẽ phải

/** Vị trí gần nhất trên một đường gấp khúc. */
export function nearestOnLine(p: LL, line: LL[]): { d: number; i: number; q: LL; along: number } {
  let best = { d: Infinity, i: 0, q: line[0]!, along: 0 }, acc = 0;
  const k = Math.cos(p[1] * RAD);
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, ay] = line[i]!, [bx, by] = line[i + 1]!;
    const vx = (bx - ax) * k, vy = by - ay, wx = (p[0] - ax) * k, wy = p[1] - ay;
    const L = vx * vx + vy * vy, t = L ? Math.max(0, Math.min(1, (wx * vx + wy * vy) / L)) : 0;
    const q: LL = [ax + (bx - ax) * t, ay + (by - ay) * t], d = distM(p[0], p[1], q[0], q[1]), seg = distM(ax, ay, bx, by);
    if (d < best.d) best = { d, i, q, along: acc + seg * t };
    acc += seg;
  }
  return best;
}

interface Snap { e: number; d: number; q: LL; i: number; frac: number }

export class Router {
  private xy: Int32Array; private a: Uint32Array; private b: Uint32Array;
  private len: Float32Array; private cls: Uint8Array; private acc: Uint8Array; private speed: Uint8Array;
  private head: Uint32Array; private adj: Uint32Array; // trạng thái = cạnh*2 + chiều; adj liệt kê trạng thái rời khỏi nút
  private bearOut: Float32Array; private bearIn: Float32Array;
  private bans = new Map<number, number[]>();
  private base: number[] = [];
  readonly m: number;

  constructor(private parts: GraphData[]) {
    const N = parts.reduce((s, p) => s + p.n, 0), M = (this.m = parts.reduce((s, p) => s + p.m, 0));
    this.xy = new Int32Array(N * 2); this.a = new Uint32Array(M); this.b = new Uint32Array(M);
    this.len = new Float32Array(M); this.cls = new Uint8Array(M); this.acc = new Uint8Array(M); this.speed = new Uint8Array(M);
    // Nút giao ở hai gói là một nếu trùng toạ độ (cùng nguồn dữ liệu nên trùng tới từng 1e-6 độ)
    const seen = new Map<number, number>();
    let n = 0, m = 0;
    parts.forEach((p) => {
      const id = new Uint32Array(p.n), own: Array<[number, number]> = [];
      for (let i = 0; i < p.n; i++) {
        const x = p.xy[i * 2]!, y = p.xy[i * 2 + 1]!, key = (x - 1e8) * 3e7 + y;
        let g = parts.length > 1 ? seen.get(key) : undefined;
        if (g === undefined) { g = n++; this.xy[g * 2] = x; this.xy[g * 2 + 1] = y; if (parts.length > 1) own.push([key, g]); }
        id[i] = g;
      }
      for (const [k, g] of own) seen.set(k, g); // chỉ ghép giữa các gói, không ghép trong cùng gói (cầu vượt)
      for (let e = 0; e < p.m; e++) { this.a[m + e] = id[p.a[e]!]!; this.b[m + e] = id[p.b[e]!]!; }
      this.len.set(p.len, m); this.cls.set(p.cls, m); this.acc.set(p.acc, m); this.speed.set(p.speed, m);
      for (let i = 0; i < p.bans.length; i += 2) {
        const f = p.bans[i]! + m * 2, l = this.bans.get(f) ?? [];
        l.push(p.bans[i + 1]! + m * 2); this.bans.set(f, l);
      }
      this.base.push(m);
      m += p.m;
    });
    this.head = new Uint32Array(n + 1);
    for (let e = 0; e < M; e++) { this.head[this.a[e]! + 1]!++; this.head[this.b[e]! + 1]!++; }
    for (let i = 0; i < n; i++) this.head[i + 1]! += this.head[i]!;
    const pos = this.head.slice(); this.adj = new Uint32Array(M * 2);
    this.bearOut = new Float32Array(M * 2); this.bearIn = new Float32Array(M * 2);
    for (let e = 0; e < M; e++) {
      this.adj[pos[this.a[e]!]!++] = e * 2; this.adj[pos[this.b[e]!]!++] = e * 2 + 1;
      const g = this.line(e), l = g.length;
      const s = bearing(g[0]![0], g[0]![1], g[1]![0], g[1]![1]), t = bearing(g[l - 2]![0], g[l - 2]![1], g[l - 1]![0], g[l - 1]![1]);
      this.bearOut[e * 2] = s; this.bearIn[e * 2] = t; this.bearOut[e * 2 + 1] = t + 180; this.bearIn[e * 2 + 1] = s + 180;
    }
  }

  private part(e: number): [GraphData, number] {
    let k = this.base.length - 1;
    while (this.base[k]! > e) k--;
    return [this.parts[k]!, e - this.base[k]!];
  }
  private nameOf(e: number): string {
    const [p, i] = this.part(e), n = p.names[p.name[i]!]!;
    return /[^\u0000-\u024f\u1e00-\u1eff\u2000-\u206f\u0300-\u036f]/.test(n) ? '' : n; // bỏ tên không phải chữ Latinh
  }

  /** Hình dạng của cạnh theo chiều a → b. */
  private line(e: number): LL[] {
    const [p, i] = this.part(e), out: LL[] = [];
    let x = p.xy[p.a[i]! * 2]!, y = p.xy[p.a[i]! * 2 + 1]!, o = p.geo[i]!;
    const end = p.geo[i + 1]!;
    out.push([x / 1e6, y / 1e6]);
    const read = () => { let v = 0, s = 0, c; do { c = p.blob[o++]!; v |= (c & 127) << s; s += 7; } while (c & 128); return (v >>> 1) ^ -(v & 1); };
    while (o < end) { x += read(); y += read(); out.push([x / 1e6, y / 1e6]); }
    out.push([p.xy[p.b[i]! * 2]! / 1e6, p.xy[p.b[i]! * 2 + 1]! / 1e6]);
    return out;
  }

  private snap(p: LL, mode: TravelMode, extra: number): Snap[] {
    const [f, bw] = BITS[mode], any = f | bw;
    let best = Infinity;
    const found: Snap[] = [];
    for (let e = 0; e < this.m; e++) {
      if (!(this.acc[e]! & any) || (this.cls[e]! & CLS) === FERRY) continue;
      const a = this.a[e]!;
      // Cạnh không thể gần hơn (khoảng cách tới đầu cạnh − chiều dài cạnh)
      if (distM(p[0], p[1], this.xy[a * 2]! / 1e6, this.xy[a * 2 + 1]! / 1e6) - this.len[e]! * 1.01 > best + extra) continue;
      const line = this.line(e), r = nearestOnLine(p, line);
      if (r.d > best + extra) continue;
      best = Math.min(best, r.d);
      found.push({ e, d: r.d, q: r.q, i: r.i, frac: Math.min(1, r.along / (this.len[e]! || 1)) });
    }
    return found.filter((s) => s.d <= best + extra).sort((x, y) => x.d - y.d).slice(0, 24);
  }

  private cost(e: number, mode: TravelMode): number { // giây
    const c = this.cls[e]! & CLS;
    let v = SPEED[mode][c]!;
    if ((mode === 'car' || mode === 'motorbike') && this.speed[e]) v = Math.min(v, this.speed[e]!);
    return (this.len[e]! / v) * 3.6 + (c === FERRY ? 600 : 0); // phà: cộng 10 phút chờ
  }

  route(from: LL, to: LL, mode: TravelMode): Route | null {
    for (const extra of [40, 400]) {
      const r = this.search(from, to, mode, this.snap(from, mode, extra), this.snap(to, mode, extra));
      if (r) return r;
    }
    return null;
  }

  private search(from: LL, to: LL, mode: TravelMode, src: Snap[], dst: Snap[]): Route | null {
    const bits = BITS[mode], h2 = 3.6 / VMAX[mode], walk = 1; // đoạn nối ngoài đường: đi bộ 1 m/s
    const ok = (s: number) => (this.acc[s >> 1]! & bits[s & 1]!) !== 0;
    const motor = mode === 'car' || mode === 'motorbike';
    const S = this.m * 2, dist = new Float64Array(S).fill(Infinity), prev = new Int32Array(S).fill(-1), done = new Uint8Array(S);
    const heap = new Heap();
    const endNode = (s: number) => (s & 1 ? this.a[s >> 1]! : this.b[s >> 1]!);
    const h = (node: number) => distM(this.xy[node * 2]! / 1e6, this.xy[node * 2 + 1]! / 1e6, to[0], to[1]) * h2;
    const push = (s: number, c: number, p: number) => {
      if (c >= dist[s]!) return;
      dist[s] = c; prev[s] = p; heap.push(c + h(endNode(s)), s);
    };
    const frac = (s: number, f: number) => (s & 1 ? 1 - f : f); // phần cạnh đã đi khi tới điểm chiếu, theo chiều s
    const targets = new Map<number, Snap>();
    for (const t of dst) for (const s of [t.e * 2, t.e * 2 + 1]) if (ok(s)) targets.set(s, t);

    let best = Infinity, bestS = -1, bestPrev = -1, startSnap: Snap | null = null;
    const starts = new Map<number, Snap>();
    for (const s0 of src) for (const s of [s0.e * 2, s0.e * 2 + 1]) {
      if (!ok(s)) continue;
      const f0 = frac(s, s0.frac), c = this.cost(s0.e, mode), t = targets.get(s);
      if (t && frac(t.e * 2 + (s & 1), t.frac) >= f0) { // hai điểm nằm trên cùng một cạnh
        const v = s0.d / walk + (frac(s, t.frac) - f0) * c + t.d / walk;
        if (v < best) { best = v; bestS = s; bestPrev = -1; startSnap = s0; }
      }
      const v = s0.d / walk + (1 - f0) * c;
      if (v < dist[s]!) { starts.set(s, s0); push(s, v, -1); }
    }
    while (heap.size) {
      const key = heap.topKey(), s = heap.pop();
      if (key >= best) break;
      if (done[s]) continue;
      done[s] = 1;
      const n = endNode(s), d = dist[s]!, ban = motor ? this.bans.get(s) : undefined;
      const from0 = this.head[n]!, to0 = this.head[n + 1]!, deg = to0 - from0;
      for (let k = from0; k < to0; k++) {
        const x = this.adj[k]!;
        if (!ok(x) || ban?.includes(x)) continue;
        let turn = 0;
        if (x === (s ^ 1)) turn = deg === 1 ? 15 : mode === 'foot' ? 5 : 90; // quay đầu
        else if (deg > 2 && mode !== 'foot') {
          const a = turnAngle(this.bearIn[s]!, this.bearOut[x]!);
          turn = a < -45 ? 8 : a > 45 ? 3 : 0; // Việt Nam đi bên phải: rẽ trái mất thời gian hơn
        }
        const c = this.cost(x >> 1, mode), t = targets.get(x);
        if (t) {
          const v = d + turn + frac(x, t.frac) * c + t.d / walk;
          if (v < best) { best = v; bestS = x; bestPrev = s; }
        }
        if (!done[x]) push(x, d + turn + c, s);
      }
    }
    if (bestS < 0) return null;
    const states = [bestS];
    for (let s = bestPrev; s >= 0; s = prev[s]!) states.push(s);
    states.reverse();
    if (bestPrev >= 0 || !startSnap) startSnap = starts.get(states[0]!)!;
    return this.describe(states, startSnap, targets.get(bestS)!, mode, best);
  }

  private describe(states: number[], s0: Snap, t: Snap, mode: TravelMode, total: number): Route {
    const geometry: LL[] = [], at: number[] = [], lens: number[] = [], secs: number[] = [];
    let ferry = false;
    states.forEach((s, k) => {
      const e = s >> 1, rev = s & 1;
      let line = this.line(e), f0 = 0, f1 = 1;
      // Cắt cạnh đầu và cạnh cuối tại điểm chiếu
      const cut = (sn: Snap, tail: boolean) => { // giữ phần sau (tail) hay phần trước điểm chiếu, theo chiều đi
        const keepAfter = tail !== !!rev;
        const full = this.line(e), pts = keepAfter ? [sn.q, ...full.slice(sn.i + 1)] : [...full.slice(0, sn.i + 1), sn.q];
        return pts;
      };
      const first = k === 0, last = k === states.length - 1;
      if (first) f0 = rev ? 1 - s0.frac : s0.frac;
      if (last) f1 = rev ? 1 - t.frac : t.frac;
      if (first && last) {
        const full = this.line(e), [p, q] = rev ? [t, s0] : [s0, t];
        line = [p.q, ...full.slice(p.i + 1, q.i + 1), q.q];
      } else if (first) line = cut(s0, true);
      else if (last) line = cut(t, false);
      if (rev) line.reverse();
      at.push(Math.max(0, geometry.length - 1));
      geometry.push(...(geometry.length ? line.slice(1) : line));
      const f = Math.max(0, f1 - f0);
      lens.push((this.len[e]! * f) / 1000); secs.push(this.cost(e, mode) * f);
      if ((this.cls[e]! & CLS) === FERRY) ferry = true;
    });

    const steps: Step[] = [], minor = new Set<number>(); // minor: chỉ đổi tên đường, vẫn đi thẳng
    const bare = (x: string) => x.replace(/^(đường|phố)\s+/i, '').toLowerCase();
    const add = (type: number, name: string, k: number, exits?: number) => steps.push({
      text: viInstruction({ type, street_names: name ? [name] : undefined, roundabout_exit_count: exits, length: 0, time: 0 }),
      distanceKm: 0, durationS: 0, at: at[k]!,
    });
    const isRb = (k: number) => k < states.length && (this.cls[states[k]! >> 1]! & ROUNDABOUT) !== 0;
    const isFerry = (k: number) => (this.cls[states[k]! >> 1]! & CLS) === FERRY;
    let name = this.nameOf(states[0]! >> 1), rbExits = 0, rbStep: number | null = null;
    add(1, name, 0);
    states.forEach((s, k) => {
      if (k > 0) {
        const p = states[k - 1]!, n = p & 1 ? this.a[p >> 1]! : this.b[p >> 1]!, nn = this.nameOf(s >> 1);
        const a = turnAngle(this.bearIn[p]!, this.bearOut[s]!), deg = this.head[n + 1]! - this.head[n]!;
        if (isFerry(k) !== isFerry(k - 1)) { add(isFerry(k) ? 28 : 29, nn, k); if (nn) name = nn; }
        else if (isRb(k) && !isRb(k - 1)) { rbExits = 0; rbStep = steps.length; add(26, '', k); }
        else if (isRb(k - 1)) {
          // Đếm các lối ra đi được đã gặp trong vòng xuyến
          for (let j = this.head[n]!; j < this.head[n + 1]!; j++) {
            const x = this.adj[j]!;
            if (!(this.cls[x >> 1]! & ROUNDABOUT) && this.acc[x >> 1]! & BITS[mode][x & 1]!) { rbExits++; break; }
          }
          if (!isRb(k)) {
            if (rbStep !== null) steps[rbStep]!.text = viInstruction({ type: 26, roundabout_exit_count: Math.max(1, rbExits), length: 0, time: 0 }) + (nn ? ` (${nn})` : '');
            rbStep = null; name = nn;
          }
        } else {
          const A = Math.abs(a);
          if (s === (p ^ 1)) { add(12, nn, k); name = nn; }
          else if (deg > 2 && A > 30 && !(A <= 55 && nn === name)) { add(A > 135 ? (a > 0 ? 11 : 14) : A > 55 ? (a > 0 ? 10 : 15) : a > 0 ? 9 : 16, nn, k); name = nn; }
          else if (nn && bare(nn) !== bare(name)) { add(8, nn, k); minor.add(steps.length - 1); name = nn; }
        }
      }
      const cur = steps[steps.length - 1]!;
      cur.distanceKm += lens[k]!; cur.durationS += secs[k]!;
    });
    // Đoạn đổi tên quá ngắn thì không cần đọc riêng
    for (let i = steps.length - 1; i > 0; i--) {
      if (!minor.has(i) || steps[i]!.distanceKm >= 0.15) continue;
      steps[i - 1]!.distanceKm += steps[i]!.distanceKm; steps[i - 1]!.durationS += steps[i]!.durationS; steps.splice(i, 1);
    }
    steps.push({ text: 'Đã đến nơi', distanceKm: 0, durationS: 0, at: geometry.length - 1 });
    return { distanceKm: lens.reduce((x, y) => x + y, 0), durationS: Math.max(1, total - s0.d - t.d), geometry, steps, ferry, startGapM: s0.d, endGapM: t.d };
  }
}

class Heap {
  private k: number[] = []; private v: number[] = [];
  get size() { return this.k.length; }
  topKey() { return this.k[0]!; }
  push(key: number, val: number) {
    const { k, v } = this; let i = k.length;
    k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p]! <= key) break; k[i] = k[p]!; v[i] = v[p]!; i = p; }
    k[i] = key; v[i] = val;
  }
  pop(): number {
    const { k, v } = this, top = v[0]!, key = k.pop()!, val = v.pop()!, n = k.length;
    if (n) {
      let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1]! < k[c]!) c++; if (k[c]! >= key) break; k[i] = k[c]!; v[i] = v[c]!; i = c; }
      k[i] = key; v[i] = val;
    }
    return top;
  }
}
