// Quản lý các gói khu vực: lưu trong Cache Storage để dùng khi không có mạng, đọc thẳng từ mạng khi chưa lưu.
import { FetchSource, type RangeResponse, type Source } from 'pmtiles';

export interface PackFile { name: string; size: number }
export interface Pack { id: string; name: string; bbox: [number, number, number, number]; national?: boolean; files: PackFile[] }
export interface PackIndex { version: string; packs: Pack[] }

const CACHE = 'food-packs';
const BASE = typeof document === 'undefined' ? '' : new URL('packs/', document.baseURI).href;
let version = '';

const url = (name: string) => `${BASE}${name}?v=${version}`;
export const packBytes = (p: Pack) => p.files.reduce((s, f) => s + f.size, 0);
export const inPack = (p: Pack, lng: number, lat: number) => lng >= p.bbox[0] && lng <= p.bbox[2] && lat >= p.bbox[1] && lat <= p.bbox[3];

export async function loadIndex(): Promise<PackIndex> {
  const res = await fetch(new URL('packs/index.json', document.baseURI));
  if (!res.ok) throw new Error(`Không đọc được danh sách khu vực (lỗi ${res.status})`);
  const idx = (await res.json()) as PackIndex;
  version = idx.version;
  return idx;
}

/** Bản đã lưu: ưu tiên đúng phiên bản; nếu chỉ còn bản cũ thì vẫn dùng được. */
async function cached(name: string): Promise<Response | undefined> {
  if (!('caches' in window)) return undefined;
  const c = await caches.open(CACHE);
  return (await c.match(url(name), { ignoreVary: true })) ?? (await c.match(url(name), { ignoreSearch: true, ignoreVary: true }));
}

export type PackState = 'none' | 'saved' | 'outdated';
export async function packState(p: Pack): Promise<PackState> {
  if (!('caches' in window)) return 'none';
  const c = await caches.open(CACHE);
  const now = await Promise.all(p.files.map((f) => c.match(url(f.name), { ignoreVary: true })));
  if (now.every(Boolean)) return 'saved';
  const any = await Promise.all(p.files.map((f) => c.match(url(f.name), { ignoreSearch: true, ignoreVary: true })));
  return any.every(Boolean) ? 'outdated' : 'none';
}

export async function downloadPack(p: Pack, onProgress: (done: number) => void, signal: AbortSignal): Promise<void> {
  if (!('caches' in window)) throw new Error('Trình duyệt này không cho lưu dữ liệu. Hãy mở bằng https.');
  await navigator.storage?.persist?.().catch(() => false);
  const c = await caches.open(CACHE);
  let done = 0;
  for (const f of p.files) {
    if (await c.match(url(f.name), { ignoreVary: true })) { onProgress((done += f.size)); continue; }
    const res = await fetch(url(f.name), { signal });
    if (!res.ok || !res.body) throw new Error(`Tải ${p.name} thất bại (lỗi ${res.status})`);
    const chunks: BlobPart[] = [], rd = res.body.getReader();
    for (;;) {
      const { done: end, value } = await rd.read();
      if (end) break;
      chunks.push(value as BlobPart); done += value.length; onProgress(done);
    }
    const blob = new Blob(chunks);
    for (const k of await c.keys(url(f.name), { ignoreSearch: true, ignoreVary: true })) await c.delete(k);
    await c.put(url(f.name), new Response(blob));
  }
}

export async function removePack(p: Pack): Promise<void> {
  const c = await caches.open(CACHE);
  for (const f of p.files) await c.delete(url(f.name), { ignoreSearch: true, ignoreVary: true });
}

/** Nội dung một file đã giải nén. Máy chủ có thể tự giải nén .gz nên phải nhìn 2 byte đầu. */
export async function readFile(name: string): Promise<ArrayBuffer> {
  const res = (await cached(name)) ?? (await fetch(url(name)));
  if (!res.ok) throw new Error(`Không tải được dữ liệu (lỗi ${res.status})`);
  const buf = await res.arrayBuffer(), h = new Uint8Array(buf, 0, 2);
  if (h[0] !== 0x1f || h[1] !== 0x8b) return buf;
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

/** Nguồn PMTiles: đọc từ bản đã lưu, không có thì đọc từng đoạn qua mạng. */
export class PackSource implements Source {
  private blob: Promise<Blob | null> | null = null;
  private net: FetchSource;
  constructor(private file: string) { this.net = new FetchSource(url(file)); }
  getKey() { return this.file; }
  reset() { this.blob = null; }
  async getBytes(offset: number, length: number, signal?: AbortSignal): Promise<RangeResponse> {
    this.blob ??= cached(this.file).then((r) => r?.blob() ?? null);
    const b = await this.blob;
    if (b) return { data: await b.slice(offset, offset + length).arrayBuffer() };
    return this.net.getBytes(offset, length, signal);
  }
}
