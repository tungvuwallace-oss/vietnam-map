// Quản trị cổng doanh nghiệp: duyệt yêu cầu nhận quyền, duyệt vị trí tự khai, ẩn hồ sơ, khoá tài khoản.

import type { FastifyInstance } from 'fastify';
import type { Db } from '../db.ts';
import { withTx } from '../db.ts';
import { config } from '../config.ts';
import { HttpError, type Query } from '../params.ts';
import { requireAdmin, reviewerOf } from '../auth.ts';
import type { Mailer } from '../biz/mailer.ts';
import { revisions } from '../biz/profiles.ts';

const CLAIM_DECISIONS = ['approved', 'rejected', 'revoked'];

export async function bizAdminRoutes(app: FastifyInstance, { db, mailer }: { db: Db; mailer: Mailer }) {
  app.addHook('preHandler', requireAdmin);

  app.get('/admin/biz/claims', async (req) => {
    const q = req.query as Query;
    const status = q.status && ['pending', ...CLAIM_DECISIONS].includes(q.status) ? q.status : null;
    const rows = (await db.query(
      `SELECT c.id::int, c.entity_id, c.role_title, c.evidence, c.contact_phone, c.status, c.reviewer, c.review_note, c.reviewed_at, c.created_at,
              a.id::int AS account_id, a.email, a.display_name, a.email_verified_at,
              e.display_name AS entity_name, e.entity_type, e.province_name_current AS province, e.tax_id, e.public_phone AS entity_public_phone,
              e.source_url AS entity_source_url,
              (SELECT count(*)::int FROM econ.entity_claims c2 WHERE c2.entity_id = c.entity_id AND c2.status = 'approved') AS approved_for_entity
       FROM econ.entity_claims c JOIN econ.business_accounts a ON a.id = c.account_id JOIN econ.ocop_entities e ON e.id = c.entity_id
       WHERE ($1::text IS NULL OR c.status = $1) ORDER BY c.status = 'pending' DESC, c.created_at DESC LIMIT 500`, [status])).rows;
    return { results: rows };
  });

  app.patch('/admin/biz/claims/:id', async (req) => {
    const id = Number((req.params as any).id);
    const b = (req.body ?? {}) as { status?: string; note?: string };
    if (!b.status || !CLAIM_DECISIONS.includes(b.status)) throw new HttpError(400, `status phải là: ${CLAIM_DECISIONS.join(', ')}`);
    const allowedFrom = b.status === 'revoked' ? ['approved'] : ['pending'];
    const r = await db.query(
      `UPDATE econ.entity_claims c SET status = $2, reviewer = $3, review_note = $4, reviewed_at = now()
       FROM econ.business_accounts a WHERE c.id = $1 AND a.id = c.account_id AND c.status = ANY($5)
       RETURNING c.id::int, c.status, c.entity_id, a.email`,
      [id, b.status, reviewerOf(req), b.note?.slice(0, 1000) ?? null, allowedFrom]);
    if (!r.rows[0]) throw new HttpError(409, `Chỉ đổi được yêu cầu đang ở trạng thái ${allowedFrom.join('/')}`);
    const row = r.rows[0];
    await mailer.send({ to: row.email, kind: 'claim_decided', lang: 'vi', detail: `${row.status}${b.note ? ` — ${b.note.slice(0, 300)}` : ''}`, link: `${config.publicWebUrl}/#/biz` }).catch((e) => req.log.warn(e));
    const { email: _e, ...out } = row;
    return out;
  });

  app.get('/admin/biz/profiles', async (req) => {
    const q = req.query as Query;
    const rows = (await db.query(
      `SELECT p.entity_id, e.display_name AS entity_name, e.province_name_current AS province, p.location_lat, p.location_lng, p.location_status,
              p.location_reviewed_by, p.location_reviewed_at, p.hidden, p.hidden_reason, p.updated_at, p.description, p.website,
              (e.geom IS NOT NULL AND e.geocode_precision IN ('rooftop','parcel','street')) AS has_official_point
       FROM econ.entity_profiles p JOIN econ.ocop_entities e ON e.id = p.entity_id
       WHERE ($1::text IS NULL OR p.location_status = $1) ORDER BY p.location_status = 'pending' DESC NULLS LAST, p.updated_at DESC LIMIT 500`,
      [q.location_status && ['pending', 'approved', 'rejected'].includes(q.location_status) ? q.location_status : null])).rows;
    return { results: rows };
  });

  app.patch('/admin/biz/entity-profiles/:id', async (req) => {
    const id = (req.params as any).id as string;
    const b = (req.body ?? {}) as { location_status?: string; hidden?: boolean; hidden_reason?: string };
    if (b.location_status && !['approved', 'rejected'].includes(b.location_status)) throw new HttpError(400, 'location_status phải là approved hoặc rejected');
    const actor = reviewerOf(req);
    return withTx(db, actor, 'Quản trị cổng doanh nghiệp', async (c) => {
      const cur = (await c.query(`SELECT * FROM econ.entity_profiles WHERE entity_id = $1 FOR UPDATE`, [id])).rows[0];
      if (!cur) throw new HttpError(404, 'Chủ thể chưa có hồ sơ tự khai');
      if (b.location_status && cur.location_lat == null) throw new HttpError(409, 'Hồ sơ không có vị trí tự khai');
      const row = (await c.query(
        `UPDATE econ.entity_profiles SET
           location_status = coalesce($2, location_status),
           location_reviewed_by = CASE WHEN $2::text IS NULL THEN location_reviewed_by ELSE $5 END,
           location_reviewed_at = CASE WHEN $2::text IS NULL THEN location_reviewed_at ELSE now() END,
           hidden = coalesce($3, hidden), hidden_reason = CASE WHEN $3::boolean IS NULL THEN hidden_reason WHEN $3 THEN $4 ELSE NULL END
         WHERE entity_id = $1 RETURNING entity_id, location_status, location_reviewed_by, location_reviewed_at, hidden, hidden_reason`,
        [id, b.location_status ?? null, typeof b.hidden === 'boolean' ? b.hidden : null, b.hidden_reason?.slice(0, 500) ?? null, actor])).rows[0];
      await c.query(`INSERT INTO econ.profile_revisions (entity_id, actor, before, after) VALUES ($1, $2, $3, $4)`,
        [id, actor, JSON.stringify({ location_status: cur.location_status, hidden: cur.hidden }), JSON.stringify(row)]);
      return row;
    });
  });

  app.patch('/admin/biz/product-profiles/:id', async (req) => {
    const id = (req.params as any).id as string;
    const b = (req.body ?? {}) as { hidden?: boolean; hidden_reason?: string };
    if (typeof b.hidden !== 'boolean') throw new HttpError(400, 'Cần hidden: true/false');
    const r = await db.query(
      `UPDATE econ.product_profiles SET hidden = $2, hidden_reason = CASE WHEN $2 THEN $3 ELSE NULL END WHERE product_id = $1
       RETURNING product_id, hidden, hidden_reason`, [id, b.hidden, b.hidden_reason?.slice(0, 500) ?? null]);
    if (!r.rows[0]) throw new HttpError(404, 'Sản phẩm chưa có hồ sơ tự khai');
    const ent = (await db.query(`SELECT entity_id FROM econ.ocop_products WHERE id = $1`, [id])).rows[0];
    await db.query(`INSERT INTO econ.profile_revisions (entity_id, product_id, actor, after) VALUES ($1, $2, $3, $4)`,
      [ent.entity_id, id, reviewerOf(req), JSON.stringify(r.rows[0])]);
    return r.rows[0];
  });

  app.get('/admin/biz/entities/:id/revisions', async (req) => ({ results: await revisions(db, (req.params as any).id, 200) }));

  app.get('/admin/biz/accounts', async () => ({
    results: (await db.query(
      `SELECT a.id::int, a.email, a.display_name, a.status, a.email_verified_at, a.created_at, a.last_login_at,
              (SELECT count(*)::int FROM econ.entity_claims c WHERE c.account_id = a.id AND c.status = 'approved') AS approved_claims
       FROM econ.business_accounts a ORDER BY a.created_at DESC LIMIT 1000`)).rows,
  }));

  app.patch('/admin/biz/accounts/:id', async (req) => {
    const id = Number((req.params as any).id);
    const b = (req.body ?? {}) as { status?: string };
    if (!b.status || !['active', 'suspended'].includes(b.status)) throw new HttpError(400, 'status phải là active hoặc suspended');
    const r = await db.query(`UPDATE econ.business_accounts SET status = $2 WHERE id = $1 RETURNING id::int, status`, [id, b.status]);
    if (!r.rows[0]) throw new HttpError(404, 'Không có tài khoản này');
    if (b.status === 'suspended') await db.query(`DELETE FROM econ.business_sessions WHERE account_id = $1`, [id]);
    return r.rows[0];
  });
}
