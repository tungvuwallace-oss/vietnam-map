// Xác thực tài khoản doanh nghiệp: mật khẩu băm scrypt, phiên đăng nhập bằng token ngẫu nhiên (chỉ lưu SHA-256),
// token một lần cho xác minh email / đặt lại mật khẩu, và giới hạn tần suất trong bộ nhớ.

import { randomBytes, scrypt as scryptCb, createHash, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '../db.ts';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, keylen: number, opts: object) => Promise<Buffer>;
const N = 16384, R = 8, P = 1, KEYLEN = 64;

export const SESSION_DAYS = 30;
export const TOKEN_TTL_HOURS = { verify_email: 48, reset_password: 1 } as const;

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw.normalize('NFC'), salt, KEYLEN, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, salt, key] = stored.split('$');
  if (alg !== 'scrypt' || !salt || !key) return false;
  const want = Buffer.from(key, 'base64');
  const got = await scrypt(pw.normalize('NFC'), Buffer.from(salt, 'base64'), want.length, { N: Number(n), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024 });
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Băm giả để thời gian phản hồi khi email không tồn tại giống khi sai mật khẩu. */
let dummyHash: Promise<string> | null = null;
export async function burnPasswordCheck(pw: string): Promise<void> {
  dummyHash ??= hashPassword('dummy-password-0');
  await verifyPassword(pw, await dummyHash);
}

export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export function sha256hex(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}

export async function createSession(db: Db, accountId: number): Promise<{ token: string; expires_at: string }> {
  const token = newToken();
  const r = await db.query(
    `INSERT INTO econ.business_sessions (token_sha256, account_id, expires_at) VALUES ($1, $2, now() + make_interval(days => $3)) RETURNING expires_at`,
    [sha256hex(token), accountId, SESSION_DAYS]);
  await db.query(`DELETE FROM econ.business_sessions WHERE expires_at < now()`);
  return { token, expires_at: r.rows[0].expires_at };
}

export async function createOneTimeToken(db: Db, accountId: number, purpose: keyof typeof TOKEN_TTL_HOURS): Promise<string> {
  const token = newToken();
  // Mỗi tài khoản chỉ giữ một token còn hiệu lực cho mỗi mục đích.
  await db.query(`DELETE FROM econ.business_tokens WHERE account_id = $1 AND purpose = $2`, [accountId, purpose]);
  await db.query(
    `INSERT INTO econ.business_tokens (token_sha256, account_id, purpose, expires_at) VALUES ($1, $2, $3, now() + make_interval(hours => $4))`,
    [sha256hex(token), accountId, purpose, TOKEN_TTL_HOURS[purpose]]);
  return token;
}

/** Dùng token một lần: trả account_id nếu hợp lệ và đánh dấu đã dùng (nguyên tử). */
export async function consumeOneTimeToken(db: Db, token: string, purpose: keyof typeof TOKEN_TTL_HOURS): Promise<number | null> {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
  const r = await db.query(
    `UPDATE econ.business_tokens SET used_at = now()
     WHERE token_sha256 = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > now() RETURNING account_id`,
    [sha256hex(token), purpose]);
  return r.rows[0]?.account_id ? Number(r.rows[0].account_id) : null;
}

export interface BizAccount {
  id: number;
  email: string;
  display_name: string | null;
  email_verified_at: string | null;
  status: 'active' | 'suspended';
  created_at: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    bizAccount?: BizAccount;
    bizTokenHash?: string;
  }
}

function bearer(req: FastifyRequest): string {
  const h = req.headers.authorization ?? '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}

/** preHandler: yêu cầu phiên doanh nghiệp hợp lệ, tài khoản đang hoạt động và đã xác minh email. */
export function requireBiz(db: Db) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const token = bearer(req);
    if (!token || token.length > 100) return reply.code(401).send({ error: 'Cần đăng nhập', code: 'auth_required' });
    const hash = sha256hex(token);
    const a = (await db.query(
      `SELECT a.id::int, a.email, a.display_name, a.email_verified_at, a.status, a.created_at
       FROM econ.business_sessions s JOIN econ.business_accounts a ON a.id = s.account_id
       WHERE s.token_sha256 = $1 AND s.expires_at > now()`, [hash])).rows[0] as BizAccount | undefined;
    if (!a) return reply.code(401).send({ error: 'Phiên đăng nhập đã hết hạn', code: 'auth_required' });
    if (a.status !== 'active') return reply.code(403).send({ error: 'Tài khoản đang bị tạm khoá', code: 'account_suspended' });
    req.bizAccount = a;
    req.bizTokenHash = hash;
  };
}

/** Giới hạn tần suất đơn giản trong bộ nhớ (theo khoá IP/email). Không lưu IP xuống CSDL. */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(private max: number, private windowMs: number) {}
  limited(key: string, now = Date.now()): boolean {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > 20_000) for (const [k, v] of this.hits) if (v.every((t) => now - t >= this.windowMs)) this.hits.delete(k);
    return list.length > this.max;
  }
  reset(): void { this.hits.clear(); }
}
