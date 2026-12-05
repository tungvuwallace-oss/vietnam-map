// Cổng doanh nghiệp: chủ thể OCOP tự đăng ký tài khoản, xin quyền quản lý hồ sơ, và cập nhật thông tin TỰ KHAI.
// Thông tin chính thức (tên, sản phẩm, sao, quyết định, hạn) chỉ đọc. Xem docs/BUSINESS_PORTAL.md.

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { BIZ_TERMS_VERSION, isEmail, passwordProblem, validateEntityProfile, validateProductProfile } from '@vnmap/core';
import type { Db } from '../db.ts';
import { config } from '../config.ts';
import { HttpError } from '../params.ts';
import {
  hashPassword, verifyPassword, burnPasswordCheck, createSession, createOneTimeToken, consumeOneTimeToken, requireBiz, RateLimiter,
} from '../biz/auth.ts';
import type { Mailer } from '../biz/mailer.ts';
import { assertOwner, entityProfile, productProfiles, saveEntityProfile, saveProductProfile, revisions } from '../biz/profiles.ts';

/** Giới hạn: đăng ký/quên mật khẩu 10 lần/giờ/IP; đăng nhập 20 lần/15 phút/IP và 10 lần/15 phút/email. */
export const bizLimits = {
  signup: new RateLimiter(10, 3_600_000),
  loginIp: new RateLimiter(20, 900_000),
  loginEmail: new RateLimiter(10, 900_000),
  claims: new RateLimiter(20, 86_400_000),
};

function body(req: FastifyRequest): Record<string, any> {
  const b = req.body;
  return b && typeof b === 'object' ? (b as Record<string, any>) : {};
}

function langOf(b: Record<string, any>): string {
  return ['vi', 'en', 'zh', 'ja', 'ko'].includes(b.lang) ? b.lang : 'vi';
}

function link(path: string, token: string): string {
  return `${config.publicWebUrl}/#/biz/${path}?token=${encodeURIComponent(token)}`;
}

/** Chỉ dev/test khi chưa có SMTP: kèm token trong phản hồi để thử luồng. Luôn tắt ở production. */
function devEcho(token: string | null): { dev_token?: string } {
  return config.bizDevEchoTokens && !config.smtpUrl && token ? { dev_token: token } : {};
}

export async function bizRoutes(app: FastifyInstance, { db, mailer }: { db: Db; mailer: Mailer }) {
  const auth = requireBiz(db);

  app.get('/api/biz/terms', async () => ({ terms_version: BIZ_TERMS_VERSION }));

  app.post('/api/biz/register', { bodyLimit: 8 * 1024 }, async (req, reply) => {
    if (bizLimits.signup.limited(`ip:${req.ip}`)) throw new HttpError(429, 'Too many requests, please try again later');
    const b = body(req);
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
    if (!isEmail(email)) throw new HttpError(400, 'Email không hợp lệ');
    const pw = passwordProblem(b.password);
    if (pw) return reply.code(400).send({ error: 'Mật khẩu chưa đạt yêu cầu', code: pw });
    if (b.accept_terms !== true || b.terms_version !== BIZ_TERMS_VERSION) {
      return reply.code(400).send({ error: 'Cần đồng ý điều khoản hiện hành', code: 'terms_required', terms_version: BIZ_TERMS_VERSION });
    }
    const displayName = typeof b.display_name === 'string' ? b.display_name.trim().slice(0, 120) || null : null;
    const lang = langOf(b);
    const hash = await hashPassword(b.password);
    const ins = await db.query(
      `INSERT INTO econ.business_accounts (email, password_hash, display_name, terms_version) VALUES ($1, $2, $3, $4)
       ON CONFLICT ((lower(email))) DO NOTHING RETURNING id::int`, [email, hash, displayName, BIZ_TERMS_VERSION]);
    let token: string | null = null;
    if (ins.rows[0]) {
      token = await createOneTimeToken(db, ins.rows[0].id, 'verify_email');
      await mailer.send({ to: email, kind: 'verify_email', lang, link: link('verify', token) });
    } else {
      // Không tiết lộ email đã tồn tại: phản hồi giống hệt, chỉ gửi email báo cho chủ email.
      await mailer.send({ to: email, kind: 'account_exists', lang, link: `${config.publicWebUrl}/#/biz/forgot` });
    }
    return reply.code(202).send({ ok: true, message: 'Nếu email hợp lệ, chúng tôi đã gửi liên kết xác minh.', ...devEcho(token) });
  });

  app.post('/api/biz/verify', { bodyLimit: 2048 }, async (req) => {
    const id = await consumeOneTimeToken(db, body(req).token, 'verify_email');
    if (!id) throw new HttpError(400, 'Liên kết xác minh không hợp lệ hoặc đã hết hạn');
    await db.query(`UPDATE econ.business_accounts SET email_verified_at = coalesce(email_verified_at, now()) WHERE id = $1`, [id]);
    return { ok: true };
  });

  app.post('/api/biz/verify/resend', { bodyLimit: 2048 }, async (req, reply) => {
    if (bizLimits.signup.limited(`ip:${req.ip}`)) throw new HttpError(429, 'Too many requests, please try again later');
    const b = body(req);
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
    let token: string | null = null;
    if (isEmail(email)) {
      const a = (await db.query(`SELECT id::int FROM econ.business_accounts WHERE lower(email) = $1 AND email_verified_at IS NULL AND status = 'active'`, [email])).rows[0];
      if (a) {
        token = await createOneTimeToken(db, a.id, 'verify_email');
        await mailer.send({ to: email, kind: 'verify_email', lang: langOf(b), link: link('verify', token) });
      }
    }
    return reply.code(202).send({ ok: true, ...devEcho(token) });
  });

  app.post('/api/biz/login', { bodyLimit: 4096 }, async (req, reply) => {
    const b = body(req);
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
    if (bizLimits.loginIp.limited(`ip:${req.ip}`) || bizLimits.loginEmail.limited(`em:${email}`)) {
      throw new HttpError(429, 'Too many requests, please try again later');
    }
    const pw = typeof b.password === 'string' ? b.password.slice(0, 200) : '';
    const a = isEmail(email)
      ? (await db.query(`SELECT id::int, email, display_name, password_hash, email_verified_at, status FROM econ.business_accounts WHERE lower(email) = $1`, [email])).rows[0]
      : null;
    if (!a) { await burnPasswordCheck(pw); throw new HttpError(401, 'Email hoặc mật khẩu không đúng'); }
    if (!(await verifyPassword(pw, a.password_hash))) throw new HttpError(401, 'Email hoặc mật khẩu không đúng');
    if (a.status !== 'active') return reply.code(403).send({ error: 'Tài khoản đang bị tạm khoá', code: 'account_suspended' });
    if (!a.email_verified_at) return reply.code(403).send({ error: 'Cần xác minh email trước khi đăng nhập', code: 'email_unverified' });
    await db.query(`UPDATE econ.business_accounts SET last_login_at = now() WHERE id = $1`, [a.id]);
    const s = await createSession(db, a.id);
    return { token: s.token, expires_at: s.expires_at, account: { id: a.id, email: a.email, display_name: a.display_name } };
  });

  app.post('/api/biz/logout', { preHandler: auth }, async (req, reply) => {
    await db.query(`DELETE FROM econ.business_sessions WHERE token_sha256 = $1`, [req.bizTokenHash]);
    return reply.code(204).send();
  });

  app.post('/api/biz/password/forgot', { bodyLimit: 2048 }, async (req, reply) => {
    if (bizLimits.signup.limited(`ip:${req.ip}`)) throw new HttpError(429, 'Too many requests, please try again later');
    const b = body(req);
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
    let token: string | null = null;
    if (isEmail(email)) {
      const a = (await db.query(`SELECT id::int FROM econ.business_accounts WHERE lower(email) = $1 AND status = 'active'`, [email])).rows[0];
      if (a) {
        token = await createOneTimeToken(db, a.id, 'reset_password');
        await mailer.send({ to: email, kind: 'reset_password', lang: langOf(b), link: link('reset', token) });
      }
    }
    return reply.code(202).send({ ok: true, message: 'Nếu email có tài khoản, chúng tôi đã gửi liên kết đặt lại mật khẩu.', ...devEcho(token) });
  });

  app.post('/api/biz/password/reset', { bodyLimit: 4096 }, async (req, reply) => {
    const b = body(req);
    const pw = passwordProblem(b.password);
    if (pw) return reply.code(400).send({ error: 'Mật khẩu chưa đạt yêu cầu', code: pw });
    const id = await consumeOneTimeToken(db, b.token, 'reset_password');
    if (!id) throw new HttpError(400, 'Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn');
    // Đặt lại mật khẩu qua email cũng chứng minh sở hữu email; đăng xuất mọi phiên cũ.
    await db.query(`UPDATE econ.business_accounts SET password_hash = $2, email_verified_at = coalesce(email_verified_at, now()) WHERE id = $1`, [id, await hashPassword(b.password)]);
    await db.query(`DELETE FROM econ.business_sessions WHERE account_id = $1`, [id]);
    return { ok: true };
  });

  // ───────────── Cần đăng nhập ─────────────

  app.get('/api/biz/me', { preHandler: auth }, async (req) => {
    const a = req.bizAccount!;
    const claims = (await db.query(
      `SELECT c.id::int, c.entity_id, c.role_title, c.status, c.review_note, c.created_at, c.reviewed_at,
              e.display_name AS entity_name, e.entity_type, e.province_name_current AS province
       FROM econ.entity_claims c JOIN econ.ocop_entities e ON e.id = c.entity_id
       WHERE c.account_id = $1 ORDER BY c.created_at DESC`, [a.id])).rows;
    return { account: a, claims, terms_version: BIZ_TERMS_VERSION };
  });

  app.patch('/api/biz/me', { preHandler: auth, bodyLimit: 4096 }, async (req) => {
    const b = body(req);
    const a = req.bizAccount!;
    if (b.display_name !== undefined) {
      const n = typeof b.display_name === 'string' ? b.display_name.trim().slice(0, 120) || null : null;
      await db.query(`UPDATE econ.business_accounts SET display_name = $2 WHERE id = $1`, [a.id, n]);
    }
    if (b.new_password !== undefined) {
      const cur = (await db.query(`SELECT password_hash FROM econ.business_accounts WHERE id = $1`, [a.id])).rows[0];
      if (!(await verifyPassword(String(b.current_password ?? ''), cur.password_hash))) throw new HttpError(401, 'Mật khẩu hiện tại không đúng');
      const pw = passwordProblem(b.new_password);
      if (pw) throw new HttpError(400, `Mật khẩu chưa đạt yêu cầu (${pw})`);
      await db.query(`UPDATE econ.business_accounts SET password_hash = $2 WHERE id = $1`, [a.id, await hashPassword(b.new_password)]);
      await db.query(`DELETE FROM econ.business_sessions WHERE account_id = $1 AND token_sha256 <> $2`, [a.id, req.bizTokenHash]);
    }
    return { ok: true };
  });

  // Xoá tài khoản (quyền xoá dữ liệu cá nhân). Hồ sơ tự khai thuộc về chủ thể nên được giữ lại, không còn gắn với tài khoản.
  app.delete('/api/biz/me', { preHandler: auth, bodyLimit: 4096 }, async (req, reply) => {
    const a = req.bizAccount!;
    const cur = (await db.query(`SELECT password_hash FROM econ.business_accounts WHERE id = $1`, [a.id])).rows[0];
    if (!(await verifyPassword(String(body(req).password ?? ''), cur.password_hash))) throw new HttpError(401, 'Mật khẩu không đúng');
    await db.query(`DELETE FROM econ.business_accounts WHERE id = $1`, [a.id]);
    return reply.code(204).send();
  });

  // Tìm chủ thể để xin quyền quản lý (chỉ tên + tỉnh, không trả dữ liệu riêng tư).
  app.get('/api/biz/entities', { preHandler: auth }, async (req) => {
    const q = String((req.query as any).q ?? '').trim();
    if (q.length < 2) throw new HttpError(400, 'Nhập ít nhất 2 ký tự');
    const like = `%${q.normalize('NFC').replace(/[%_\\]/g, '\\$&')}%`;
    const rows = (await db.query(
      `SELECT e.id, e.display_name, e.entity_type, e.province_name_current AS province, e.commune_name_current AS commune,
              (SELECT count(*)::int FROM econ.ocop_products p WHERE p.entity_id = e.id) AS products
       FROM econ.ocop_entities e
       WHERE e.merged_into IS NULL AND e.verification_status <> 'rejected'
         AND (app.vn_ascii(e.display_name) LIKE app.vn_ascii($1) OR e.id = $2)
       ORDER BY similarity(app.vn_ascii(e.display_name), app.vn_ascii($2)) DESC, e.display_name LIMIT 20`, [like, q])).rows;
    return { results: rows };
  });

  app.post('/api/biz/claims', { preHandler: auth, bodyLimit: 8 * 1024 }, async (req, reply) => {
    const a = req.bizAccount!;
    if (bizLimits.claims.limited(`acc:${a.id}`)) throw new HttpError(429, 'Too many requests, please try again later');
    const b = body(req);
    const entityId = typeof b.entity_id === 'string' ? b.entity_id : '';
    const ent = (await db.query(`SELECT id FROM econ.ocop_entities WHERE id = $1 AND merged_into IS NULL AND verification_status <> 'rejected'`, [entityId])).rows[0];
    if (!ent) throw new HttpError(404, 'Không có chủ thể này');
    const s = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) || null : null);
    const evidence = s(b.evidence, 1000);
    if (!evidence) throw new HttpError(400, 'Cần thông tin để đối chiếu (mã số thuế, số giấy ĐKKD hoặc số quyết định OCOP)');
    const phone = s(b.contact_phone, 40);
    if (phone && !/^\+?[\d\s().-]{6,30}$/.test(phone)) throw new HttpError(400, 'Số điện thoại không hợp lệ');
    try {
      const r = await db.query(
        `INSERT INTO econ.entity_claims (account_id, entity_id, role_title, evidence, contact_phone) VALUES ($1, $2, $3, $4, $5)
         RETURNING id::int, entity_id, status, created_at`, [a.id, entityId, s(b.role_title, 120), evidence, phone]);
      return reply.code(201).send(r.rows[0]);
    } catch (e: any) {
      if (e.code === '23505') throw new HttpError(409, 'Bạn đã có yêu cầu đang chờ hoặc đã được duyệt cho chủ thể này');
      throw e;
    }
  });

  // Rút yêu cầu đang chờ / từ bỏ quyền quản lý.
  app.delete('/api/biz/claims/:id', { preHandler: auth }, async (req, reply) => {
    const r = await db.query(
      `UPDATE econ.entity_claims SET status = CASE WHEN status = 'pending' THEN 'rejected' ELSE 'revoked' END,
         review_note = 'Người dùng tự rút', reviewed_at = now(), reviewer = 'self'
       WHERE id = $1 AND account_id = $2 AND status IN ('pending', 'approved')`, [Number((req.params as any).id), req.bizAccount!.id]);
    if (!r.rowCount) throw new HttpError(404, 'Không có yêu cầu này');
    return reply.code(204).send();
  });

  // Hồ sơ để chỉnh sửa: phần chính thức (chỉ đọc, có nguồn) + phần tự khai.
  app.get('/api/biz/entities/:id', { preHandler: auth }, async (req) => {
    const id = (req.params as any).id as string;
    await assertOwner(db, req.bizAccount!.id, id);
    const official = (await db.query(
      `SELECT id, entity_type, display_name, legal_name, province_name_current, commune_name_current, address_current,
              verification_status, source_id, source_url, collected_at
       FROM econ.ocop_entities WHERE id = $1`, [id])).rows[0];
    const products = (await db.query(
      `SELECT id, product_name, product_group, sector_code, star_rating, recognition_decision_no, recognition_date, valid_until, public_status,
              source_id, source_url, collected_at
       FROM econ.v_ocop_products_public WHERE entity_id = $1 ORDER BY public_status = 'valid' DESC, star_rating DESC NULLS LAST, product_name`, [id])).rows;
    const pp = await productProfiles(db, products.map((p) => p.id));
    return {
      official, profile: await entityProfile(db, id),
      products: products.map((p) => ({ ...p, profile: pp.get(p.id) ?? null })),
    };
  });

  app.put('/api/biz/entities/:id/profile', { preHandler: auth, bodyLimit: 64 * 1024 }, async (req, reply) => {
    const v = validateEntityProfile(req.body);
    if (!v.ok) return reply.code(400).send({ error: 'Dữ liệu không hợp lệ', errors: v.errors });
    return saveEntityProfile(db, req.bizAccount!.id, (req.params as any).id, v.value);
  });

  app.put('/api/biz/products/:id/profile', { preHandler: auth, bodyLimit: 32 * 1024 }, async (req, reply) => {
    const v = validateProductProfile(req.body);
    if (!v.ok) return reply.code(400).send({ error: 'Dữ liệu không hợp lệ', errors: v.errors });
    return saveProductProfile(db, req.bizAccount!.id, (req.params as any).id, v.value);
  });

  app.get('/api/biz/entities/:id/revisions', { preHandler: auth }, async (req) => {
    const id = (req.params as any).id as string;
    await assertOwner(db, req.bizAccount!.id, id);
    return { results: await revisions(db, id, 50) };
  });
}
