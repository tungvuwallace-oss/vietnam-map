// Hàng đợi duyệt và thao tác của người quản trị trên dữ liệu kinh tế.
// Mọi thay đổi đi qua withTx → trigger econ.audit_trigger ghi lại ai, lúc nào, trước/sau.

import { canTransitionVerification, canTransitionLegal, validateEconRecord, ECON_SCHEMAS, type EconKind, type VerificationStatus, type LegalStatus } from '@vnmap/core';
import { withTx, type Db } from '../db.ts';
import { HttpError } from '../params.ts';

export const EDITABLE_TABLES = ['ocop_entities', 'ocop_products', 'ocop_locations', 'industrial_assets', 'industrial_boundaries'] as const;
export type EditableTable = (typeof EDITABLE_TABLES)[number];

export function assertTable(t: string): asserts t is EditableTable {
  if (!(EDITABLE_TABLES as readonly string[]).includes(t)) throw new HttpError(400, `Bảng không hợp lệ: ${t}`);
}

/** Trường được phép sửa qua giao diện quản trị (không cho sửa id, geom tính sẵn, batch…). */
const EDITABLE_FIELDS: Record<EditableTable, string[]> = {
  ocop_entities: ['entity_type', 'legal_name', 'display_name', 'tax_id', 'address_current', 'province_name_current', 'province_code',
    'commune_name_current', 'commune_code', 'latitude', 'longitude', 'geocode_precision', 'website', 'public_phone', 'record_status',
    'source_document_number', 'verification_notes'],
  ocop_products: ['product_name', 'product_group', 'product_description', 'star_rating', 'recognition_decision_no', 'recognition_date',
    'valid_until', 'certification_status', 'verification_notes'],
  ocop_locations: ['location_type', 'name', 'address_current', 'province_name_current', 'commune_name_current', 'latitude', 'longitude',
    'geocode_precision', 'is_publicly_visitible', 'record_status', 'verification_notes'],
  industrial_assets: ['name', 'subtype', 'province_name_current', 'province_code', 'commune_name_current', 'commune_code', 'latitude', 'longitude',
    'legal_status', 'operating_status', 'area_ha_planned', 'area_ha_established', 'area_ha_operating', 'occupancy_rate_pct', 'occupancy_as_of',
    'infrastructure_developer', 'decision_no', 'decision_date', 'boundary_type', 'website', 'verification_notes'],
  industrial_boundaries: ['boundary_type', 'source_document_number', 'notes'],
};

/** Loại bản ghi tương ứng để tái dùng bộ kiểm tra ở core. */
function kindOf(table: EditableTable, row: Record<string, any>): EconKind {
  if (table === 'industrial_assets') return row.asset_type === 'industrial_park' ? 'industrial_parks' : 'industrial_clusters';
  return table as EconKind;
}

/** Đưa bản ghi DB về dạng dòng CSV của template để kiểm tra lại sau khi sửa. */
function asTemplateRow(table: EditableTable, row: Record<string, any>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === null || v === undefined) out[k] = '';
    else if (v instanceof Date) out[k] = v.toISOString();
    else out[k] = String(v);
  }
  if (table === 'industrial_assets') {
    if (row.asset_type === 'industrial_park') { out.park_type = out.subtype ?? ''; out.investment_decision_no = out.decision_no ?? ''; }
    else { out.cluster_type = out.subtype ?? ''; out.establishment_decision_no = out.decision_no ?? ''; }
  }
  return out;
}

export async function listReview(db: Db, opts: { status?: string; type?: string; table?: string; limit?: number }) {
  const params: unknown[] = [opts.status ?? 'open'];
  let where = 'r.status = $1';
  if (opts.type) { params.push(opts.type); where += ` AND r.item_type = $${params.length}`; }
  if (opts.table) { params.push(opts.table); where += ` AND r.table_name = $${params.length}`; }
  params.push(Math.min(opts.limit ?? 200, 1000));
  const rows = (await db.query(
    `SELECT r.*, coalesce(e.display_name, p.product_name, l.name, a.name, b.id) AS record_label,
            coalesce(e2.display_name, a2.name) AS other_label
     FROM econ.review_items r
     LEFT JOIN econ.ocop_entities e ON r.table_name = 'ocop_entities' AND e.id = r.record_id
     LEFT JOIN econ.ocop_products p ON r.table_name = 'ocop_products' AND p.id = r.record_id
     LEFT JOIN econ.ocop_locations l ON r.table_name = 'ocop_locations' AND l.id = r.record_id
     LEFT JOIN econ.industrial_assets a ON r.table_name = 'industrial_assets' AND a.id = r.record_id
     LEFT JOIN econ.industrial_boundaries b ON r.table_name = 'industrial_boundaries' AND b.id = r.record_id
     LEFT JOIN econ.ocop_entities e2 ON r.table_name = 'ocop_entities' AND e2.id = r.other_record_id
     LEFT JOIN econ.industrial_assets a2 ON r.table_name = 'industrial_assets' AND a2.id = r.other_record_id
     WHERE ${where}
     ORDER BY r.priority, r.created_at
     LIMIT $${params.length}`, params)).rows;
  const counts = (await db.query(`SELECT item_type, count(*)::int AS n FROM econ.review_items WHERE status = 'open' GROUP BY 1`)).rows;
  return { results: rows, open: Object.fromEntries(counts.map((c) => [c.item_type, c.n])) };
}

export async function getRecord(db: Db, table: EditableTable, id: string) {
  const geomCol = table === 'industrial_assets' ? 'centroid' : 'geom';
  const r = (await db.query(`SELECT *, ST_AsGeoJSON(${geomCol})::json AS geometry FROM econ.${table} WHERE id = $1`, [id])).rows[0];
  if (!r) throw new HttpError(404, 'Không tìm thấy bản ghi');
  delete r.geom; delete r.centroid;
  const audit = (await db.query(
    `SELECT id, action, actor, reason, old_row, new_row, at FROM econ.audit_log WHERE table_name = $1 AND record_id = $2 ORDER BY at DESC LIMIT 100`,
    [table, id])).rows;
  const reviews = (await db.query(
    `SELECT * FROM econ.review_items WHERE table_name = $1 AND (record_id = $2 OR other_record_id = $2) ORDER BY created_at DESC`, [table, id])).rows;
  return { record: r, audit, reviews };
}

/** Sửa bản ghi (có kiểm tra lại toàn bộ bằng quy tắc ở core). */
export async function correctRecord(db: Db, table: EditableTable, id: string, changes: Record<string, unknown>, actor: string, note: string | null) {
  const allowed = EDITABLE_FIELDS[table];
  const bad = Object.keys(changes).filter((k) => !allowed.includes(k));
  if (bad.length) throw new HttpError(400, `Không được sửa trường: ${bad.join(', ')}`);
  if (Object.keys(changes).length === 0) throw new HttpError(400, 'Không có thay đổi');

  return withTx(db, actor, note ?? 'correct', async (c) => {
    const cur = (await c.query(`SELECT * FROM econ.${table} WHERE id = $1 FOR UPDATE`, [id])).rows[0];
    if (!cur) throw new HttpError(404, 'Không tìm thấy bản ghi');
    if ('legal_status' in changes && !canTransitionLegal(cur.legal_status as LegalStatus, changes.legal_status as LegalStatus)) {
      throw new HttpError(409, `Không thể chuyển trạng thái pháp lý ${cur.legal_status} → ${changes.legal_status}`);
    }
    const next = { ...cur, ...changes };
    if (table !== 'industrial_boundaries') {
      const kind = kindOf(table, next);
      const v = validateEconRecord(kind, asTemplateRow(table, next));
      // Chỉ chặn lỗi ở các trường đang sửa hoặc liên quan; lỗi cũ có sẵn không chặn việc sửa trường khác.
      const touched = new Set(Object.keys(changes).flatMap((k) => k === 'decision_no' ? ['investment_decision_no', 'establishment_decision_no'] : k === 'subtype' ? ['park_type', 'cluster_type'] : [k]));
      const relevant = v.errors.filter((e) => touched.has(e.field) || ((e.field === 'latitude' || e.field === 'longitude') && (touched.has('latitude') || touched.has('longitude'))) || (e.field === 'operating_status' && touched.has('legal_status')));
      if (relevant.length) throw new HttpError(400, relevant.map((e) => `${e.field}: ${e.message}`).join('; '));
      for (const k of Object.keys(changes)) if (k in ECON_SCHEMAS[kind]) (changes as any)[k] = v.value[k] ?? (changes as any)[k];
    }
    const keys = Object.keys(changes);
    const sets = keys.map((k, i) => `${k} = $${i + 2}`);
    await c.query(`UPDATE econ.${table} SET ${sets.join(', ')} WHERE id = $1`,
      [id, ...keys.map((k) => (changes as any)[k] === '' ? null : (changes as any)[k])]);
    return (await c.query(`SELECT * FROM econ.${table} WHERE id = $1`, [id])).rows[0];
  });
}

export async function setVerification(db: Db, table: EditableTable, id: string, to: VerificationStatus, actor: string, note: string | null) {
  return withTx(db, actor, note ?? `verification → ${to}`, async (c) => {
    const cur = (await c.query(`SELECT verification_status FROM econ.${table} WHERE id = $1 FOR UPDATE`, [id])).rows[0];
    if (!cur) throw new HttpError(404, 'Không tìm thấy bản ghi');
    if (!canTransitionVerification(cur.verification_status, to)) {
      throw new HttpError(409, `Không thể chuyển trạng thái xác minh ${cur.verification_status} → ${to}`);
    }
    const notesCol = table === 'industrial_boundaries' ? 'notes' : 'verification_notes';
    await c.query(
      `UPDATE econ.${table} SET verification_status = $2,
         last_verified_at = CASE WHEN $2 IN ('official_verified','cross_checked') THEN now() ELSE last_verified_at END,
         ${notesCol} = coalesce($3, ${notesCol})
       WHERE id = $1`, [id, to, note]);
  });
}

export type Resolution = 'verified' | 'cross_checked' | 'corrected' | 'merged' | 'rejected' | 'kept_separate' | 'reverify' | 'dismissed';

/**
 * Xử lý một mục trong hàng đợi.
 * - verified / cross_checked: nâng trạng thái xác minh bản ghi.
 * - corrected: áp dụng `changes` rồi đóng mục.
 * - merged (chỉ cặp nghi trùng): bản ghi `merge_from` gắn merged_into = bản giữ lại, bị ẩn khỏi bản đồ; sản phẩm/địa điểm chuyển sang.
 * - rejected: loại bản ghi (ẩn, giữ lịch sử).
 * - kept_separate: hai bản ghi khác nhau; không hỏi lại cặp này.
 * - reverify: hạ về chưa xác minh để kiểm tra lại.
 */
export async function resolveReview(db: Db, reviewId: number, body: {
  resolution: Resolution; note?: string; changes?: Record<string, unknown>; keep?: string;
}, actor: string) {
  const item = (await db.query(`SELECT * FROM econ.review_items WHERE id = $1`, [reviewId])).rows[0];
  if (!item) throw new HttpError(404, 'Không có mục duyệt này');
  if (item.status !== 'open') throw new HttpError(409, 'Mục này đã được xử lý');
  const table = item.table_name as string;
  assertTable(table);
  const note = body.note?.slice(0, 2000) ?? null;

  switch (body.resolution) {
    case 'verified':
      await setVerification(db, table, item.record_id, 'official_verified', actor, note);
      break;
    case 'cross_checked':
      await setVerification(db, table, item.record_id, 'cross_checked', actor, note);
      break;
    case 'rejected':
      await setVerification(db, table, item.record_id, 'rejected', actor, note);
      break;
    case 'reverify':
      await setVerification(db, table, item.record_id, 'unverified', actor, note);
      break;
    case 'corrected':
      if (!body.changes) throw new HttpError(400, 'Cần changes');
      await correctRecord(db, table, item.record_id, body.changes, actor, note);
      break;
    case 'merged': {
      if (item.item_type !== 'duplicate_candidate') throw new HttpError(400, 'Chỉ gộp được cặp nghi trùng');
      if (table !== 'ocop_entities' && table !== 'industrial_assets') throw new HttpError(400, 'Bảng này không hỗ trợ gộp');
      const keep = body.keep ?? item.record_id;
      if (keep !== item.record_id && keep !== item.other_record_id) throw new HttpError(400, 'keep phải là một trong hai bản ghi');
      const drop = keep === item.record_id ? item.other_record_id : item.record_id;
      await withTx(db, actor, note ?? `merge ${drop} → ${keep}`, async (c) => {
        await c.query(`UPDATE econ.${table} SET merged_into = $2, verification_notes = concat_ws(' | ', verification_notes, $3::text) WHERE id = $1`,
          [drop, keep, `Gộp vào ${keep}`]);
        await c.query(`UPDATE econ.${table} SET merged_into = $2 WHERE merged_into = $1`, [drop, keep]); // gộp dây chuyền
        if (table === 'ocop_entities') {
          await c.query(`UPDATE econ.ocop_products SET entity_id = $2 WHERE entity_id = $1`, [drop, keep]);
          await c.query(`UPDATE econ.ocop_locations SET entity_id = $2 WHERE entity_id = $1`, [drop, keep]);
        } else {
          await c.query(`UPDATE econ.industrial_boundaries SET asset_id = $2 WHERE asset_id = $1`, [drop, keep]);
        }
      });
      break;
    }
    case 'kept_separate':
      if (item.item_type !== 'duplicate_candidate') throw new HttpError(400, 'kept_separate chỉ dùng cho cặp nghi trùng');
      break;
    case 'dismissed':
      break;
    default:
      throw new HttpError(400, 'resolution không hợp lệ');
  }

  await db.query(
    `UPDATE econ.review_items SET status = CASE WHEN $2::text = 'dismissed' THEN 'dismissed' ELSE 'resolved' END,
       resolution = $2, reviewer = $3, review_note = $4, resolved_at = now() WHERE id = $1`,
    [reviewId, body.resolution === 'cross_checked' ? 'verified' : body.resolution, actor, note]);
  // Bản ghi đã được xử lý dứt điểm → đóng các mục "chưa xác minh" khác của nó.
  if (['verified', 'cross_checked', 'rejected'].includes(body.resolution)) {
    await db.query(
      `UPDATE econ.review_items SET status = 'resolved', resolution = $3, reviewer = $4, resolved_at = now(), review_note = 'Đóng theo mục #' || $5::text
       WHERE status = 'open' AND item_type = 'unverified' AND table_name = $1 AND record_id = $2`,
      [table, item.record_id, body.resolution === 'rejected' ? 'rejected' : 'verified', actor, String(reviewId)]);
  }
  return { ok: true };
}

// ───────────── Danh mục tham chiếu ─────────────

export async function upsertProvinces(db: Db, rows: Array<ReturnType<typeof import('./adapters.ts').mapProvinceRow>>, actor: string) {
  return withTx(db, actor, 'seed provinces', async (c) => {
    let n = 0;
    for (const p of rows) {
      if (!p.province_id || !p.province_name) continue;
      await c.query(
        `INSERT INTO econ.admin_areas (province_id, province_name, province_type, merger_note, effective_date, source_id, verification_status, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (province_id) DO UPDATE SET province_name = EXCLUDED.province_name, province_type = EXCLUDED.province_type,
           merger_note = EXCLUDED.merger_note, effective_date = EXCLUDED.effective_date, source_id = EXCLUDED.source_id,
           verification_status = EXCLUDED.verification_status, notes = EXCLUDED.notes`,
        [p.province_id, p.province_name, p.province_type, p.merger_note, p.effective_date, p.source_id, p.verification_status, p.notes]);
      n++;
    }
    return n;
  });
}
