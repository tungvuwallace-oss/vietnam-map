// Hồ sơ tự khai của chủ thể OCOP / sản phẩm: đọc, ghi (kèm lịch sử), và bản công khai.

import type pg from 'pg';
import type { EntityProfileInput, ProductProfileInput } from '@vnmap/core';
import type { Db } from '../db.ts';
import { withTx } from '../db.ts';
import { HttpError } from '../params.ts';

const ENTITY_COLS = `entity_id, description, cooperation_note, seeking, website, public_email, public_phone, founded_year, employees_range,
  annual_capacity, export_markets, certifications, location_lat, location_lng, location_status, location_reviewed_at,
  hidden, hidden_reason, updated_at`;
const PRODUCT_COLS = `product_id, description, specifications, annual_output, min_order, hidden, hidden_reason, updated_at`;

/** Tài khoản có quyền quản lý chủ thể (yêu cầu nhận quyền đã duyệt)? */
export async function assertOwner(db: Db | pg.PoolClient, accountId: number, entityId: string): Promise<void> {
  const r = await db.query(
    `SELECT 1 FROM econ.entity_claims c JOIN econ.ocop_entities e ON e.id = c.entity_id
     WHERE c.account_id = $1 AND c.entity_id = $2 AND c.status = 'approved' AND e.merged_into IS NULL AND e.verification_status <> 'rejected'`,
    [accountId, entityId]);
  if (!r.rowCount) throw new HttpError(403, 'Bạn chưa được duyệt quyền quản lý hồ sơ này');
}

export async function entityProfile(db: Db | pg.PoolClient, entityId: string) {
  return (await db.query(`SELECT ${ENTITY_COLS} FROM econ.entity_profiles WHERE entity_id = $1`, [entityId])).rows[0] ?? null;
}

export async function productProfiles(db: Db | pg.PoolClient, productIds: string[]) {
  if (!productIds.length) return new Map<string, any>();
  const rows = (await db.query(`SELECT ${PRODUCT_COLS} FROM econ.product_profiles WHERE product_id = ANY($1)`, [productIds])).rows;
  return new Map(rows.map((r) => [r.product_id as string, r]));
}

/** Bản công khai: bỏ hồ sơ bị ẩn, bỏ vị trí chưa duyệt, bỏ trường nội bộ. Luôn gắn nhãn tự khai. */
export function publicEntityProfile(p: any) {
  if (!p || p.hidden) return null;
  const approved = p.location_status === 'approved' && p.location_lat != null;
  return {
    self_declared: true,
    description: p.description, cooperation_note: p.cooperation_note, seeking: p.seeking,
    website: p.website, public_email: p.public_email, public_phone: p.public_phone,
    founded_year: p.founded_year, employees_range: p.employees_range, annual_capacity: p.annual_capacity,
    export_markets: p.export_markets, certifications: p.certifications,
    location: approved ? { lat: p.location_lat, lng: p.location_lng, reviewed_at: p.location_reviewed_at } : null,
    updated_at: p.updated_at,
  };
}

export function publicProductProfile(p: any) {
  if (!p || p.hidden) return null;
  return { self_declared: true, description: p.description, specifications: p.specifications, annual_output: p.annual_output, min_order: p.min_order, updated_at: p.updated_at };
}

function snapshot(p: any) {
  if (!p) return null;
  const { updated_at: _u, ...rest } = p;
  return rest;
}

export async function saveEntityProfile(db: Db, accountId: number, entityId: string, input: EntityProfileInput) {
  return withTx(db, `biz:${accountId}`, 'Doanh nghiệp tự cập nhật hồ sơ', async (c) => {
    await assertOwner(c, accountId, entityId);
    const cur = (await c.query(`SELECT ${ENTITY_COLS} FROM econ.entity_profiles WHERE entity_id = $1 FOR UPDATE`, [entityId])).rows[0];
    const base = cur ?? { description: {}, cooperation_note: {}, seeking: [], export_markets: [], certifications: [], location_lat: null, location_lng: null, location_status: null };
    const n: any = { ...base };
    for (const k of ['description', 'cooperation_note', 'seeking', 'website', 'public_email', 'public_phone', 'founded_year',
      'employees_range', 'annual_capacity', 'export_markets', 'certifications'] as const) {
      if (input[k] !== undefined) n[k] = input[k];
    }
    let locationChanged = false;
    if (input.location !== undefined) {
      const lat = input.location?.lat ?? null, lng = input.location?.lng ?? null;
      locationChanged = lat !== base.location_lat || lng !== base.location_lng;
      if (locationChanged) {
        n.location_lat = lat; n.location_lng = lng;
        // Vị trí mới phải được quản trị viên duyệt trước khi lên bản đồ.
        n.location_status = lat === null ? null : 'pending';
        n.location_reviewed_at = null;
      }
    }
    const row = (await c.query(
      `INSERT INTO econ.entity_profiles (entity_id, description, cooperation_note, seeking, website, public_email, public_phone, founded_year,
         employees_range, annual_capacity, export_markets, certifications, location_lat, location_lng, location_status, updated_by_account, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, now())
       ON CONFLICT (entity_id) DO UPDATE SET description = EXCLUDED.description, cooperation_note = EXCLUDED.cooperation_note,
         seeking = EXCLUDED.seeking, website = EXCLUDED.website, public_email = EXCLUDED.public_email, public_phone = EXCLUDED.public_phone,
         founded_year = EXCLUDED.founded_year, employees_range = EXCLUDED.employees_range, annual_capacity = EXCLUDED.annual_capacity,
         export_markets = EXCLUDED.export_markets, certifications = EXCLUDED.certifications,
         location_lat = EXCLUDED.location_lat, location_lng = EXCLUDED.location_lng, location_status = EXCLUDED.location_status,
         location_reviewed_by = CASE WHEN $17 THEN NULL ELSE econ.entity_profiles.location_reviewed_by END,
         location_reviewed_at = CASE WHEN $17 THEN NULL ELSE econ.entity_profiles.location_reviewed_at END,
         updated_by_account = EXCLUDED.updated_by_account, updated_at = now()
       RETURNING ${ENTITY_COLS}`,
      [entityId, JSON.stringify(n.description ?? {}), JSON.stringify(n.cooperation_note ?? {}), n.seeking ?? [], n.website ?? null,
        n.public_email ?? null, n.public_phone ?? null, n.founded_year ?? null, n.employees_range ?? null, n.annual_capacity ?? null,
        n.export_markets ?? [], n.certifications ?? [], n.location_lat ?? null, n.location_lng ?? null, n.location_status ?? null,
        accountId, locationChanged])).rows[0];
    await c.query(
      `INSERT INTO econ.profile_revisions (entity_id, account_id, actor, before, after) VALUES ($1, $2, $3, $4, $5)`,
      [entityId, accountId, `biz:${accountId}`, cur ? JSON.stringify(snapshot(cur)) : null, JSON.stringify(snapshot(row))]);
    return row;
  });
}

export async function saveProductProfile(db: Db, accountId: number, productId: string, input: ProductProfileInput) {
  return withTx(db, `biz:${accountId}`, 'Doanh nghiệp tự cập nhật sản phẩm', async (c) => {
    const prod = (await c.query(`SELECT entity_id FROM econ.ocop_products WHERE id = $1 AND verification_status <> 'rejected'`, [productId])).rows[0];
    if (!prod) throw new HttpError(404, 'Không có sản phẩm này');
    await assertOwner(c, accountId, prod.entity_id);
    const cur = (await c.query(`SELECT ${PRODUCT_COLS} FROM econ.product_profiles WHERE product_id = $1 FOR UPDATE`, [productId])).rows[0];
    const n: any = { description: {}, ...cur };
    for (const k of ['description', 'specifications', 'annual_output', 'min_order'] as const) if (input[k] !== undefined) n[k] = input[k];
    const row = (await c.query(
      `INSERT INTO econ.product_profiles (product_id, description, specifications, annual_output, min_order, updated_by_account, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, now())
       ON CONFLICT (product_id) DO UPDATE SET description = EXCLUDED.description, specifications = EXCLUDED.specifications,
         annual_output = EXCLUDED.annual_output, min_order = EXCLUDED.min_order, updated_by_account = EXCLUDED.updated_by_account, updated_at = now()
       RETURNING ${PRODUCT_COLS}`,
      [productId, JSON.stringify(n.description ?? {}), n.specifications ?? null, n.annual_output ?? null, n.min_order ?? null, accountId])).rows[0];
    await c.query(
      `INSERT INTO econ.profile_revisions (entity_id, product_id, account_id, actor, before, after) VALUES ($1, $2, $3, $4, $5, $6)`,
      [prod.entity_id, productId, accountId, `biz:${accountId}`, cur ? JSON.stringify(snapshot(cur)) : null, JSON.stringify(snapshot(row))]);
    return row;
  });
}

export async function revisions(db: Db, entityId: string, limit = 100) {
  return (await db.query(
    `SELECT id, entity_id, product_id, actor, before, after, created_at FROM econ.profile_revisions WHERE entity_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2`,
    [entityId, limit])).rows;
}
