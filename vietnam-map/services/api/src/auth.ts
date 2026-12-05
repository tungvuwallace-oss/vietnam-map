import { timingSafeEqual, createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from './config.ts';

// GĐ1: một token quản trị chung (ADMIN_TOKEN). Thay bằng tài khoản thật trước GĐ2.

function sha(s: string) {
  return createHash('sha256').update(s).digest();
}

export function isAdminToken(token: string): boolean {
  if (config.adminToken.length < 12) return false;
  return timingSafeEqual(sha(token), sha(config.adminToken));
}

export async function requireAdmin(req: FastifyRequest, reply: FastifyReply) {
  const h = req.headers.authorization ?? '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!token || !isAdminToken(token)) {
    return reply.code(401).send({ error: 'Cần token quản trị hợp lệ' });
  }
}

/** Tên người duyệt ghi vào audit log: header X-Reviewer nếu có, mặc định "admin". */
export function reviewerOf(req: FastifyRequest): string {
  const r = req.headers['x-reviewer'];
  const name = (Array.isArray(r) ? r[0] : r)?.trim().slice(0, 64);
  return name ? `admin:${name}` : 'admin';
}
