// Nhập dữ liệu kinh tế: file CSV → import_batches + staging_rows (kiểm tra) → bảng xuất bản (publish).
// Không bao giờ ghi đè bản ghi đã xác minh bằng dữ liệu chưa xác minh; xung đột → hàng đợi duyệt.

import { createHash } from 'node:crypto';
import type pg from 'pg';
import {
  parseCsv, validateEconRecord, findDuplicateCandidates, canTransitionLegal, ocopPublicStatus, ECON_SCHEMAS,
  type EconKind, type Issue, type LegalStatus, type VerificationStatus,
} from '@vnmap/core';
import { withTx, type Db } from '../db.ts';
import { findAdapter, type Row } from './adapters.ts';

export interface StageResult {
  batchId: number;
  kind: EconKind;
  adapter?: string;
  total: number;
  valid: number;
  invalid: number;
  withWarnings: number;
  sampleErrors: Array<{ row: number; id: string | null; errors: Issue[] }>;
}

/** Header bắt buộc theo template (trường required trong schema). */
export function requiredHeaders(kind: EconKind): string[] {
  return Object.entries(ECON_SCHEMAS[kind]).filter(([, s]) => s.required).map(([f]) => f);
}

const TABLE: Record<Exclude<EconKind, 'sources_registry'>, string> = {
  ocop_entities: 'ocop_entities',
  ocop_products: 'ocop_products',
  ocop_locations: 'ocop_locations',
  industrial_parks: 'industrial_assets',
  industrial_clusters: 'industrial_assets',
  industrial_boundaries: 'industrial_boundaries',
};

export function tableOf(kind: EconKind): string {
  return kind === 'sources_registry' ? 'sources' : TABLE[kind];
}

/** Đoán loại dữ liệu từ tên file chuẩn (ocop_entities.csv …) hoặc adapter. */
export function detectKind(fileName: string, headers: string[]): { kind: EconKind; adapter?: string } | null {
  const base = fileName.split(/[\\/]/).pop()!.replace(/\.csv$/i, '') as EconKind;
  if (base in ECON_SCHEMAS) return { kind: base };
  const a = findAdapter(fileName, headers);
  return a ? { kind: a.kind, adapter: a.file } : null;
}

export async function stageCsv(db: Db, opts: {
  text: string;
  fileName: string;
  kind?: EconKind;
  actor: string;
  rawPath?: string;
  today?: Date;
}): Promise<StageResult> {
  const { headers, rows: parsed } = parseCsv(opts.text);
  const detected = opts.kind ? { kind: opts.kind, adapter: findAdapter(opts.fileName, headers)?.file } : detectKind(opts.fileName, headers);
  if (!detected) throw new Error(`Không nhận ra loại dữ liệu của file "${opts.fileName}". Đặt tên theo template (vd ocop_entities.csv) hoặc truyền kind.`);
  const { kind } = detected;
  const adapter = detected.adapter ? findAdapter(opts.fileName, headers) : undefined;
  const importedAt = new Date().toISOString();

  if (!adapter) {
    const missing = requiredHeaders(kind).filter((h) => !headers.includes(h));
    if (missing.length) throw new Error(`File ${opts.fileName} thiếu cột bắt buộc: ${missing.join(', ')}`);
  }

  const knownSources = new Set<string>((await db.query('SELECT source_id FROM econ.sources')).rows.map((r) => r.source_id));
  const provinces = new Map<string, string>((await db.query('SELECT province_id, province_name FROM econ.admin_areas')).rows.map((r) => [r.province_id, r.province_name]));
  const idField = kind === 'sources_registry' ? 'source_id' : 'id';
  const seen = new Map<string, number>();

  const staged = parsed.map((raw, i) => {
    const rowNo = i + 2; // dòng 1 là header
    let row: Row = raw;
    const adapterNotes: string[] = [];
    if (adapter) {
      const m = adapter.map(raw, { provinces, importedAt });
      row = m.row;
      adapterNotes.push(...m.notes);
    }
    const v = validateEconRecord(kind, row, { today: opts.today, knownSources: kind === 'sources_registry' ? undefined : knownSources });
    const id = (v.value[idField] as string | null) ?? null;
    if (id) {
      if (seen.has(id)) v.errors.push({ field: idField, message: `trùng id với dòng ${seen.get(id)} trong cùng file` });
      else seen.set(id, rowNo);
    }
    const warnings = [...v.warnings, ...adapterNotes.map((m) => ({ field: '_adapter', message: m }))];
    return { rowNo, id, raw, data: v.value, errors: v.errors, warnings, ok: v.errors.length === 0 };
  });

  const sha = createHash('sha256').update(opts.text).digest('hex');
  return withTx(db, opts.actor, `stage ${opts.fileName}`, async (c) => {
    const b = await c.query(
      `INSERT INTO econ.import_batches (kind, file_name, file_sha256, raw_path, imported_by, rows_total, rows_valid, rows_invalid, rows_warning)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [kind, opts.fileName, sha, opts.rawPath ?? null, opts.actor, staged.length,
       staged.filter((s) => s.ok).length, staged.filter((s) => !s.ok).length, staged.filter((s) => s.warnings.length).length]);
    const batchId = Number(b.rows[0].id);
    for (const s of staged) {
      await c.query(
        `INSERT INTO econ.staging_rows (batch_id, row_no, record_id, raw, data, errors, warnings, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [batchId, s.rowNo, s.id, s.raw, s.data, JSON.stringify(s.errors), JSON.stringify(s.warnings), s.ok ? 'valid' : 'invalid']);
    }
    return {
      batchId, kind, adapter: adapter?.file,
      total: staged.length,
      valid: staged.filter((s) => s.ok).length,
      invalid: staged.filter((s) => !s.ok).length,
      withWarnings: staged.filter((s) => s.warnings.length).length,
      sampleErrors: staged.filter((s) => !s.ok).slice(0, 20).map((s) => ({ row: s.rowNo, id: s.id, errors: s.errors })),
    };
  });
}

// ───────────── Xuất bản ─────────────

export interface PublishResult {
  batchId: number;
  inserted: number;
  updated: number;
  heldForReview: number;
  failed: number;
  reviewItems: number;
}

type Data = Record<string, any>;

/** Cột đích + giá trị cho từng loại. Trả về [cột, giá trị, biểu thức SQL tuỳ chọn cho cột]. */
function targetColumns(kind: EconKind, d: Data): Array<[string, unknown, string?]> {
  type Col = [string, unknown, string?];
  const pick = (...fields: string[]): Col[] => fields.map((f): Col => [f, d[f] ?? null]);
  const prov = ['verification_status', 'source_id', 'source_url', 'source_title', 'collected_at', 'last_verified_at'];
  switch (kind) {
    case 'sources_registry':
      return pick('source_id', 'source_owner', 'source_name', 'source_url', 'source_type', 'format_available', 'license_or_terms',
        'access_method', 'update_frequency', 'last_accessed_at', 'coverage', 'reliability_tier', 'notes');
    case 'ocop_entities':
      return pick('id', 'entity_type', 'legal_name', 'display_name', 'tax_id', 'address_source', 'address_current', 'province_name_current',
        'province_code', 'commune_name_current', 'commune_code', 'latitude', 'longitude', 'geocode_precision', 'website', 'public_phone',
        'source_document_number', 'source_published_at', 'verification_notes', ...prov)
        .concat([['record_status', d.record_status ?? 'unknown']]);
    case 'ocop_products':
      return pick('id', 'entity_id', 'product_name', 'product_group', 'product_description', 'star_rating', 'recognition_decision_no',
        'recognition_date', 'valid_until', 'certification_status', 'product_image_url', 'source_document_number', 'source_published_at',
        'verification_notes', ...prov);
    case 'ocop_locations':
      return pick('id', 'entity_id', 'location_type', 'name', 'address_source', 'address_current', 'province_name_current', 'province_code',
        'commune_name_current', 'commune_code', 'latitude', 'longitude', 'geocode_precision', 'is_publicly_visitible', 'verification_notes', ...prov)
        .concat([['record_status', d.record_status ?? 'unknown']]);
    case 'industrial_parks':
    case 'industrial_clusters': {
      const park = kind === 'industrial_parks';
      return pick('id', 'name', 'province_name_current', 'province_code', 'commune_name_current', 'commune_code', 'address_source',
        'latitude', 'longitude', 'legal_status', 'operating_status', 'area_ha_planned', 'area_ha_established', 'area_ha_operating',
        'occupancy_rate_pct', 'occupancy_as_of', 'infrastructure_developer', 'decision_date', 'boundary_type', 'website', 'verification_notes', ...prov)
        .concat([
          ['asset_type', park ? 'industrial_park' : 'industrial_cluster'],
          ['subtype', park ? d.park_type : d.cluster_type],
          ['decision_no', park ? d.investment_decision_no ?? null : d.establishment_decision_no ?? null],
        ]);
    }
    case 'industrial_boundaries': {
      const geomExpr = d.geometry_format === 'wkt' ? 'ST_Multi(ST_GeomFromText(?, 4326))' : 'ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(?), 4326))';
      const geometry = d.geometry_format === 'geojson' ? geojsonGeometry(d.geometry) : d.geometry;
      return pick('id', 'asset_id', 'boundary_type', 'source_document_number', 'notes', ...prov).concat([['geom', geometry, geomExpr]]);
    }
  }
}

function geojsonGeometry(text: string): string {
  const g = JSON.parse(text);
  return JSON.stringify(g.type === 'Feature' ? g.geometry : g);
}

const VERIFIED: VerificationStatus[] = ['official_verified', 'cross_checked'];

export async function publishBatch(db: Db, batchId: number, actor: string, opts: { today?: Date } = {}): Promise<PublishResult> {
  return withTx(db, actor, `publish batch ${batchId}`, async (c) => {
    const b = await c.query(`SELECT id, kind, status FROM econ.import_batches WHERE id = $1 FOR UPDATE`, [batchId]);
    if (!b.rows[0]) throw new Error(`Không có lô ${batchId}`);
    if (b.rows[0].status !== 'staged') throw new Error(`Lô ${batchId} đang ở trạng thái ${b.rows[0].status}, không xuất bản được`);
    const kind = b.rows[0].kind as EconKind;
    const table = tableOf(kind);
    const key = kind === 'sources_registry' ? 'source_id' : 'id';
    const rows = (await c.query(`SELECT id, row_no, record_id, data, warnings FROM econ.staging_rows WHERE batch_id = $1 AND status = 'valid' ORDER BY row_no`, [batchId])).rows;

    const res: PublishResult = { batchId, inserted: 0, updated: 0, heldForReview: 0, failed: 0, reviewItems: 0 };
    const touched: string[] = [];

    for (const sr of rows) {
      const d = sr.data as Data;
      const id = d[key] as string;
      await c.query('SAVEPOINT row');
      try {
        const existing = kind === 'sources_registry' ? null
          : (await c.query(`SELECT * FROM econ.${table} WHERE id = $1`, [id])).rows[0];

        // Bảo vệ bản ghi đã xác minh / chuyển trạng thái pháp lý không hợp lệ.
        const hold = existing ? holdReason(kind, existing, d) : null;
        if (hold) {
          res.reviewItems += await addReview(c, {
            item_type: 'validation_warning', table_name: table, record_id: id, reason: hold,
            details: { incoming: d, staging_row_id: Number(sr.id) }, priority: 1, batch_id: batchId,
          });
          await c.query(`UPDATE econ.staging_rows SET status = 'skipped', warnings = warnings || $2 WHERE id = $1`,
            [sr.id, JSON.stringify([{ field: '_publish', message: hold }])]);
          res.heldForReview++;
          await c.query('RELEASE SAVEPOINT row');
          continue;
        }

        const cols = targetColumns(kind, d);
        const values: unknown[] = [];
        const exprs = cols.map(([, v, expr]) => {
          values.push(v);
          return (expr ?? '?').replace('?', `$${values.length}`);
        });
        const names = cols.map(([n]) => n);
        if (kind !== 'sources_registry') { names.push('batch_id'); values.push(batchId); exprs.push(`$${values.length}`); }
        const updates = names.filter((n) => n !== key).map((n) => `${n} = EXCLUDED.${n}`);
        const r = await c.query(
          `INSERT INTO econ.${table} (${names.join(', ')}) VALUES (${exprs.join(', ')})
           ON CONFLICT (${key}) DO UPDATE SET ${updates.join(', ')}
           RETURNING (xmax = 0) AS inserted`, values);
        if (r.rows[0].inserted) res.inserted++; else res.updated++;
        await c.query(`UPDATE econ.staging_rows SET status = 'published' WHERE id = $1`, [sr.id]);
        await c.query('RELEASE SAVEPOINT row');
        touched.push(id);

        if (kind !== 'sources_registry') {
          res.reviewItems += await reviewAfterPublish(c, kind, table, id, d, sr.warnings as Issue[], batchId, opts.today);
        }
      } catch (e: any) {
        await c.query('ROLLBACK TO SAVEPOINT row');
        await c.query(`UPDATE econ.staging_rows SET status = 'invalid', errors = errors || $2 WHERE id = $1`,
          [sr.id, JSON.stringify([{ field: '_database', message: dbMessage(e) }])]);
        res.failed++;
      }
    }

    if (kind === 'ocop_entities' || kind === 'industrial_parks' || kind === 'industrial_clusters') {
      res.reviewItems += await queueDuplicates(c, kind, new Set(touched), batchId);
    }

    await c.query(
      `UPDATE econ.import_batches SET status = 'published', published_at = now(),
         rows_valid = (SELECT count(*) FROM econ.staging_rows WHERE batch_id = $1 AND status IN ('valid','published','skipped')),
         rows_invalid = (SELECT count(*) FROM econ.staging_rows WHERE batch_id = $1 AND status = 'invalid')
       WHERE id = $1`, [batchId]);
    return res;
  });
}

function holdReason(kind: EconKind, existing: Data, incoming: Data): string | null {
  if (VERIFIED.includes(existing.verification_status) && incoming.verification_status === 'unverified') {
    return `Bản ghi đang "${existing.verification_status}"; dữ liệu mới chưa xác minh không được ghi đè — cần người duyệt so sánh.`;
  }
  if (kind === 'industrial_parks' || kind === 'industrial_clusters') {
    if (!canTransitionLegal(existing.legal_status as LegalStatus, incoming.legal_status as LegalStatus)) {
      return `Chuyển trạng thái pháp lý ${existing.legal_status} → ${incoming.legal_status} không hợp lệ — cần kiểm tra quyết định.`;
    }
  }
  if (existing.merged_into) return `Bản ghi đã được gộp vào ${existing.merged_into}.`;
  return null;
}

async function reviewAfterPublish(c: pg.PoolClient, kind: EconKind, table: string, id: string, d: Data, warnings: Issue[], batchId: number, today?: Date): Promise<number> {
  let n = 0;
  if (d.verification_status === 'unverified') {
    n += await addReview(c, { item_type: 'unverified', table_name: table, record_id: id, reason: 'Bản ghi chưa xác minh', priority: 3, batch_id: batchId });
  }
  const real = warnings.filter((w) => w.field !== '_publish');
  if (real.length) {
    n += await addReview(c, {
      item_type: 'validation_warning', table_name: table, record_id: id,
      reason: real.map((w) => `${w.field}: ${w.message}`).join('; '), details: { warnings: real }, priority: 2, batch_id: batchId,
    });
  }
  if (kind === 'ocop_products' && d.certification_status === 'valid' && ocopPublicStatus(d as any, today) === 'expired') {
    n += await addReview(c, {
      item_type: 'expired_certificate', table_name: table, record_id: id,
      reason: `Chứng nhận đã hết hạn ngày ${d.valid_until}; đang hiển thị là hết hạn. Kiểm tra quyết định công nhận lại.`, priority: 2, batch_id: batchId,
    });
  }
  return n;
}

async function queueDuplicates(c: pg.PoolClient, kind: EconKind, touched: Set<string>, batchId: number): Promise<number> {
  if (touched.size === 0) return 0;
  const isOcop = kind === 'ocop_entities';
  const table = isOcop ? 'ocop_entities' : 'industrial_assets';
  const rows = (await c.query(isOcop
    ? `SELECT id, display_name AS name, tax_id, NULL AS decision_no, coalesce(address_source, address_current) AS address, province_name_current AS province
       FROM econ.ocop_entities WHERE verification_status <> 'rejected' AND merged_into IS NULL`
    : `SELECT id, name, NULL AS tax_id, decision_no, address_source AS address, province_name_current AS province
       FROM econ.industrial_assets WHERE asset_type = $1 AND verification_status <> 'rejected' AND merged_into IS NULL`,
    isOcop ? [] : [kind === 'industrial_parks' ? 'industrial_park' : 'industrial_cluster'])).rows;
  const pairs = findDuplicateCandidates(rows).filter((p) => touched.has(p.a) || touched.has(p.b));
  let n = 0;
  for (const p of pairs) {
    const already = await c.query(
      `SELECT 1 FROM econ.review_items WHERE item_type = 'duplicate_candidate' AND table_name = $1 AND record_id = $2 AND other_record_id = $3
         AND (status = 'open' OR resolution = 'kept_separate')`, [table, p.a, p.b]);
    if (already.rows[0]) continue;
    n += await addReview(c, {
      item_type: 'duplicate_candidate', table_name: table, record_id: p.a, other_record_id: p.b,
      reason: DUP_LABEL[p.reason], details: { reason: p.reason, score: p.score }, priority: p.score === 1 ? 1 : 2, batch_id: batchId,
    });
  }
  return n;
}

const DUP_LABEL: Record<string, string> = {
  same_tax_id: 'Trùng mã số thuế',
  same_decision_no: 'Trùng số quyết định',
  same_name_address: 'Trùng tên và địa chỉ',
  similar_name_same_province: 'Tên gần giống, cùng tỉnh',
};

export async function addReview(c: pg.PoolClient | Db, r: {
  item_type: string; table_name: string; record_id: string; other_record_id?: string;
  reason: string; details?: unknown; priority?: number; batch_id?: number;
}): Promise<number> {
  const res = await c.query(
    `INSERT INTO econ.review_items (item_type, table_name, record_id, other_record_id, reason, details, priority, batch_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (item_type, table_name, record_id, other_record_id) WHERE status = 'open'
     DO UPDATE SET reason = EXCLUDED.reason, details = EXCLUDED.details, batch_id = EXCLUDED.batch_id
     RETURNING (xmax = 0) AS inserted`,
    [r.item_type, r.table_name, r.record_id, r.other_record_id ?? '', r.reason, JSON.stringify(r.details ?? {}), r.priority ?? 2, r.batch_id ?? null]);
  return res.rows[0]?.inserted ? 1 : 0;
}

function dbMessage(e: any): string {
  if (e?.code === '23503') return `Khoá ngoại không tồn tại: ${e.detail ?? e.message}`;
  if (e?.code === '23514') return `Vi phạm ràng buộc ${e.constraint ?? ''}: ${e.message}`;
  if (e?.code === 'XX000' || e?.code === '22023') return `Hình học không hợp lệ: ${e.message}`;
  return e?.message ?? String(e);
}

export async function discardBatch(db: Db, batchId: number, actor: string): Promise<void> {
  await withTx(db, actor, `discard batch ${batchId}`, async (c) => {
    const r = await c.query(`UPDATE econ.import_batches SET status = 'discarded' WHERE id = $1 AND status = 'staged' RETURNING id`, [batchId]);
    if (!r.rows[0]) throw new Error(`Lô ${batchId} không ở trạng thái staged`);
  });
}

/** Đánh dấu lại các chứng nhận đã hết hạn (chạy hằng ngày). */
export async function queueExpiredCertificates(db: Db): Promise<number> {
  const rows = (await db.query(
    `SELECT id, valid_until FROM econ.ocop_products
     WHERE certification_status = 'valid' AND valid_until < current_date AND verification_status <> 'rejected'`)).rows;
  let n = 0;
  for (const r of rows) {
    n += await addReview(db, {
      item_type: 'expired_certificate', table_name: 'ocop_products', record_id: r.id,
      reason: `Chứng nhận đã hết hạn ngày ${r.valid_until}; đang hiển thị là hết hạn. Kiểm tra quyết định công nhận lại.`, priority: 2,
    });
  }
  return n;
}
