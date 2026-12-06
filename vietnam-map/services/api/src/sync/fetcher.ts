// Bộ tải "lịch sự" cho đồng bộ nguồn công khai:
//  - kiểm tra robots.txt trước mọi URL (không đọc được robots do lỗi máy chủ/mạng → coi như cấm, theo RFC 9309)
//  - giãn cách tối thiểu giữa hai yêu cầu cùng host (mặc định 3 s, hoặc Crawl-delay nếu lớn hơn)
//  - User-Agent tự nhận diện, có đường dẫn liên hệ
//  - ETag / If-Modified-Since; 304 → không tải lại
//  - thử lại có lùi thời gian cho 429/5xx; KHÔNG thử lại 401/403/451 (rào cản truy cập) — báo cáo ngay
//  - lưu bản gốc bất biến vào data/raw/sync/<adapter>/<ngày>/<sha8>-<tên>
// Không vượt đăng nhập, captcha, giới hạn truy cập hay điều khoản của trang.

import { createHash } from 'node:crypto';
import { mkdir, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { parseRobots, isAllowed, type RobotsRules } from './robots.ts';

export const DEFAULT_USER_AGENT =
  process.env.SYNC_USER_AGENT ?? 'VietnamMapDataSync/0.2 (+https://github.com/tungvuwallace-oss/vietnam-map; public-data sync; contact via repository)';

/** Rào cản truy cập/giấy phép: không thử lại, ghi vào sync_runs với status = blocked. */
export class AccessBarrier extends Error {
  constructor(public readonly kind: 'robots' | 'http_denied' | 'tls' | 'network' | 'proxy_policy', message: string, public readonly url: string, public readonly httpStatus?: number) {
    super(message);
  }
}

export interface FetchResult {
  url: string;
  status: number;           // 200 hoặc 304
  notModified: boolean;
  text: string;             // rỗng nếu 304 hoặc binary
  /** Nội dung gốc khi gọi với binary: true (vd file XLSX). */
  bytes?: Uint8Array;
  sha256: string;           // của text (rỗng nếu 304)
  etag?: string;
  lastModified?: string;
  rawPath?: string;
}

export interface FetchOptions {
  method?: 'GET' | 'POST';
  body?: string;
  headers?: Record<string, string>;
  /** Giá trị đã lưu lần trước để gửi If-None-Match / If-Modified-Since. */
  cache?: { etag?: string; last_modified?: string };
  /** Tên file khi lưu bản gốc. */
  rawName?: string;
  timeoutMs?: number;
  /** Đọc nội dung dạng nhị phân (bytes) thay vì văn bản. */
  binary?: boolean;
}

export interface FetcherOptions {
  userAgent?: string;
  minIntervalMs?: number;
  rawDir?: string;          // thư mục gốc lưu bản gốc; bỏ trống thì không lưu
  adapter: string;
  maxRetries?: number;
  /** Thay thế fetch (cho test). */
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

const robotsCache = new Map<string, Promise<RobotsRules | AccessBarrier>>();
const lastHit = new Map<string, number>();

export function resetFetcherState(): void { robotsCache.clear(); lastHit.clear(); }

export class PoliteFetcher {
  readonly ua: string;
  requests = 0;
  readonly rawPaths: string[] = [];
  private readonly f: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly o: FetcherOptions) {
    this.ua = o.userAgent ?? DEFAULT_USER_AGENT;
    this.f = o.fetchImpl ?? fetch;
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  private async robots(origin: string): Promise<RobotsRules> {
    let p = robotsCache.get(origin);
    if (!p) {
      p = (async () => {
        // Lỗi mạng (kết nối bị ngắt) thì thử lại như yêu cầu thường; vẫn bắt buộc đọc được robots.txt trước khi thu thập.
        const max = this.o.maxRetries ?? 3;
        for (let attempt = 0; ; attempt++) {
          try {
            await this.throttle(origin, 0);
            this.requests++;
            const res = await this.f(`${origin}/robots.txt`, { headers: { 'user-agent': this.ua }, signal: AbortSignal.timeout(30_000) });
            if (res.status >= 400 && res.status < 500) return { rules: [] };          // không có robots.txt → cho phép
            if (!res.ok) return new AccessBarrier('robots', `robots.txt trả về HTTP ${res.status} — coi như không được phép thu thập`, `${origin}/robots.txt`, res.status);
            return parseRobots(await res.text(), this.ua);
          } catch (e) {
            const b = classifyNetworkError(e, `${origin}/robots.txt`);
            if (b.kind === 'network' && attempt < max) { await this.sleep(backoff(attempt)); continue; }
            return b;
          }
        }
      })();
      robotsCache.set(origin, p);
    }
    const r = await p;
    if (r instanceof AccessBarrier) {
      // Lỗi mạng không ghi nhớ: lần gọi sau (bảng khác) đọc lại robots.txt. Từ chối/HTTP 5xx thì giữ nguyên.
      if (r.kind === 'network') robotsCache.delete(origin);
      throw r;
    }
    return r;
  }

  private async throttle(origin: string, crawlDelaySec = 0): Promise<void> {
    const gap = Math.max(this.o.minIntervalMs ?? 3000, crawlDelaySec * 1000);
    const wait = (lastHit.get(origin) ?? 0) + gap - Date.now();
    if (wait > 0) await this.sleep(wait);
    lastHit.set(origin, Date.now());
  }

  async fetch(url: string, opts: FetchOptions = {}): Promise<FetchResult> {
    const u = new URL(url);
    const rules = await this.robots(u.origin);
    if (!isAllowed(rules, u.pathname + u.search)) {
      throw new AccessBarrier('robots', `robots.txt của ${u.host} không cho phép ${u.pathname}`, url);
    }
    const headers: Record<string, string> = { 'user-agent': this.ua, accept: '*/*', ...opts.headers };
    if (opts.cache?.etag) headers['if-none-match'] = opts.cache.etag;
    if (opts.cache?.last_modified) headers['if-modified-since'] = opts.cache.last_modified;

    const max = this.o.maxRetries ?? 3;
    for (let attempt = 0; ; attempt++) {
      await this.throttle(u.origin, rules.crawlDelaySec);
      this.requests++;
      let res: Response;
      try {
        res = await this.f(url, { method: opts.method ?? 'GET', body: opts.body, headers, signal: AbortSignal.timeout(opts.timeoutMs ?? 90_000), redirect: 'follow' });
      } catch (e) {
        const b = classifyNetworkError(e, url);
        if (b.kind === 'network' && attempt < max) { await this.sleep(backoff(attempt)); continue; }
        throw b;
      }
      if (res.status === 304) return { url, status: 304, notModified: true, text: '', sha256: '', etag: opts.cache?.etag, lastModified: opts.cache?.last_modified };
      if ([401, 403, 407, 451].includes(res.status)) {
        throw new AccessBarrier(res.status === 407 ? 'proxy_policy' : 'http_denied', `${u.host} từ chối truy cập (HTTP ${res.status})`, url, res.status);
      }
      if ((res.status === 429 || res.status >= 500) && attempt < max) {
        const ra = Number(res.headers.get('retry-after'));
        await this.sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 300) * 1000 : backoff(attempt));
        continue;
      }
      if (!res.ok) throw new AccessBarrier('network', `${u.host} trả về HTTP ${res.status} sau ${attempt + 1} lần thử`, url, res.status);
      const bytes = opts.binary ? new Uint8Array(await res.arrayBuffer()) : undefined;
      const text = bytes ? '' : await res.text();
      const sha256 = createHash('sha256').update(bytes ?? text).digest('hex');
      const out: FetchResult = {
        url, status: res.status, notModified: false, text, sha256, ...(bytes ? { bytes } : {}),
        etag: res.headers.get('etag') ?? undefined, lastModified: res.headers.get('last-modified') ?? undefined,
      };
      if (this.o.rawDir) out.rawPath = await this.keepRaw(bytes ?? text, sha256, opts.rawName ?? (u.pathname.split('/').pop() || 'index'));
      return out;
    }
  }

  private async keepRaw(text: string | Uint8Array, sha: string, name: string): Promise<string> {
    const day = new Date().toISOString().slice(0, 10);
    const safe = name.normalize('NFD').replace(/[^\w.-]+/g, '_').slice(0, 80);
    const dest = path.join(this.o.rawDir!, this.o.adapter, day, `${sha.slice(0, 8)}-${safe}`);
    await mkdir(path.dirname(dest), { recursive: true });
    try { await access(dest); } catch { await writeFile(dest, text); }
    this.rawPaths.push(dest);
    return dest;
  }
}

function backoff(attempt: number): number {
  return Math.min(60_000, 2000 * 2 ** attempt);
}

export function classifyNetworkError(e: unknown, url: string): AccessBarrier {
  const err = e as any;
  const code: string = err?.cause?.code ?? err?.code ?? '';
  const msg: string = `${err?.message ?? e}${err?.cause?.message ? ` (${err.cause.message})` : ''}`;
  if (/CERT|SSL|TLS|ERR_TLS|altname/i.test(code + msg)) return new AccessBarrier('tls', `Lỗi chứng chỉ TLS: ${msg}`, url);
  if (err?.name === 'TimeoutError' || /ECONNRESET|ETIMEDOUT|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|UND_ERR|socket/i.test(code + msg)) {
    return new AccessBarrier('network', `Lỗi mạng: ${msg}`, url);
  }
  return new AccessBarrier('network', msg, url);
}
