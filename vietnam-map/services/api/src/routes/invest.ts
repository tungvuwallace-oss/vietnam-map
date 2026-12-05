// API công khai cho 4 phiên bản nhà đầu tư: cấu hình phiên bản, hồ sơ địa phương, gửi yêu cầu kết nối.

import type { FastifyInstance } from 'fastify';
import { EDITIONS, INQUIRY_CONSENT_VERSION, validateInquiry } from '@vnmap/core';
import type { Db } from '../db.ts';
import { HttpError, type Query } from '../params.ts';
import { investProvinces, investProvinceDetail, assertInquiryTarget } from '../invest/queries.ts';

/** Giới hạn gửi đơn giản trong bộ nhớ: tối đa 5 yêu cầu / giờ / IP. IP KHÔNG được lưu xuống CSDL. */
const WINDOW_MS = 3_600_000;
const MAX_PER_WINDOW = 5;
const hits = new Map<string, number[]>();
function rateLimited(ip: string, now = Date.now()): boolean {
  const list = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 10_000) for (const [k, v] of hits) if (v.every((t) => now - t >= WINDOW_MS)) hits.delete(k);
  return list.length > MAX_PER_WINDOW;
}

export async function investRoutes(app: FastifyInstance, { db }: { db: Db }) {
  app.get('/api/editions', async (_req, reply) => {
    reply.header('cache-control', 'public, max-age=3600');
    return { editions: Object.values(EDITIONS), consent_version: INQUIRY_CONSENT_VERSION };
  });

  app.get('/api/invest/provinces', async (req, reply) => {
    reply.header('cache-control', 'public, max-age=300');
    return investProvinces(db, req.query as Query);
  });

  app.get('/api/invest/provinces/:id', async (req, reply) => {
    reply.header('cache-control', 'public, max-age=300');
    return investProvinceDetail(db, (req.params as any).id, req.query as Query);
  });

  app.post('/api/invest/inquiries', { bodyLimit: 32 * 1024 }, async (req, reply) => {
    if (rateLimited(req.ip)) throw new HttpError(429, 'Too many requests, please try again later');
    const v = validateInquiry((req.body ?? {}) as any);
    if (!v.ok) {
      if (v.spam) return reply.code(202).send({ ok: true }); // không cho bot biết đã bị chặn
      return reply.code(400).send({ error: 'invalid', fields: v.errors });
    }
    const x = v.value;
    await assertInquiryTarget(db, x.target_type, x.target_id);
    const r = await db.query(
      `INSERT INTO econ.investor_inquiries (edition, lang, target_type, target_id, organization, investor_country, sector, land_need_ha,
         timeline, message, contact_name, contact_email, consent_version, consent_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13, now()) RETURNING id, retention_until`,
      [x.edition, x.lang, x.target_type, x.target_id, x.organization, x.investor_country, x.sector, x.land_need_ha,
       x.timeline, x.message, x.contact_name, x.contact_email, x.consent_version]);
    return reply.code(201).send({ ok: true, id: Number(r.rows[0].id), retention_until: r.rows[0].retention_until });
  });
}
