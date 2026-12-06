// Truy vấn cho trang nhà đầu tư (4 phiên bản) + tên đa ngữ.
// Tên đa ngữ chỉ lấy từ econ.i18n_names của nguồn đã cho phép tái phân phối; không tự dịch.

import { EDITIONS, isEdition, isLang, pickName, type EditionId, type Lang } from '@vnmap/core';
import type { Db } from '../db.ts';
import { HttpError, type Query } from '../params.ts';
import { WB_INDICATORS } from '../sync/adapters/worldbank.ts';

export function editionOf(q: Query): { edition: EditionId; lang: Lang; fallback: Lang[] } {
  const edition = isEdition(q.edition) ? q.edition : 'vn-us';
  const e = EDITIONS[edition];
  const lang = isLang(q.lang) ? q.lang : e.defaultLang;
  // Tên theo ngôn ngữ đang chọn → tiếng Anh → tên gốc tiếng Việt. Không trộn ngôn ngữ thứ ba vào giao diện.
  const fallback = [lang, 'en' as Lang].filter((l, i, a) => a.indexOf(l) === i);
  return { edition, lang, fallback };
}

/** Tên công khai theo ngôn ngữ cho một tập bản ghi: Map<id, {lang: {name, source_id, source_url}}>. */
export async function localNames(db: Db, table: 'admin_areas' | 'industrial_assets' | 'ocop_entities', ids: string[]) {
  const out = new Map<string, Partial<Record<Lang, { name: string; source_id: string; source_url: string }>>>();
  if (!ids.length) return out;
  const rows = (await db.query(
    `SELECT n.entity_id, n.lang, n.name, n.source_id, n.source_url
     FROM econ.i18n_names n JOIN econ.sources s ON s.source_id = n.source_id AND s.redistribution_allowed
     WHERE n.entity_table = $1 AND n.entity_id = ANY($2) AND n.verification_status <> 'rejected'
     ORDER BY n.entity_id, n.lang, (n.verification_status = 'official_verified') DESC, n.collected_at DESC`, [table, ids])).rows;
  for (const r of rows) {
    const m = out.get(r.entity_id) ?? {};
    if (!m[r.lang as Lang]) m[r.lang as Lang] = { name: r.name, source_id: r.source_id, source_url: r.source_url };
    out.set(r.entity_id, m);
  }
  return out;
}

/** Gắn name_local / name_local_lang / name_local_source cho các dòng có id + name (tên gốc tiếng Việt). */
export async function attachLocalNames<T extends { id: string; name: string }>(db: Db, table: 'admin_areas' | 'industrial_assets', rows: T[], fallback: Lang[]) {
  const names = await localNames(db, table, rows.map((r) => r.id));
  return rows.map((r) => {
    const n = names.get(r.id) ?? {};
    const flat = Object.fromEntries(Object.entries(n).map(([l, v]) => [l, v!.name])) as Partial<Record<Lang, string>>;
    const picked = pickName(flat, fallback, r.name);
    return { ...r, name_local: picked.name, name_local_lang: picked.lang, name_local_source: picked.lang === 'vi' && !flat.vi ? null : n[picked.lang]?.source_id ?? null };
  });
}

const HEADLINE = ['OCOP-06', 'OCOP-04', 'OCOP-03'];

export async function investProvinces(db: Db, q: Query) {
  const { edition, lang, fallback } = editionOf(q);
  const prov = (await db.query(
    `SELECT a.province_id AS id, a.province_name AS name, a.province_type, c.industrial_parks, c.industrial_clusters, c.ocop_entities
     FROM econ.admin_areas a LEFT JOIN econ.v_coverage_by_province c ON c.province_id = a.province_id
     ORDER BY a.province_name`)).rows;
  const stats = (await db.query(
    `SELECT province_id, indicator_code, indicator_name, value, unit, as_of, period, source_id, source_url
     FROM econ.v_latest_aggregate WHERE scope = 'province' AND indicator_code = ANY($1)`, [HEADLINE])).rows;
  const byProv = new Map<string, any[]>();
  for (const s of stats) byProv.set(s.province_id, [...(byProv.get(s.province_id) ?? []), s]);
  const withNames = await attachLocalNames(db, 'admin_areas', prov, fallback);
  const national = await nationalMacro(db);
  return {
    edition, lang,
    national,
    results: withNames.map((p) => ({ ...p, indicators: byProv.get(p.id) ?? [] })),
    note: 'Chỉ tiêu là số liệu tổng hợp do nguồn công bố, không phải danh sách địa điểm.',
    sources: await attributions(db, [...new Set([...stats.map((s) => s.source_id), ...national.map((n) => n.source_id)])]),
  };
}

/** Chỉ số vĩ mô cấp quốc gia (World Bank WDI): giá trị năm mới nhất kèm chuỗi tối đa 6 năm để xem xu hướng. */
export async function nationalMacro(db: Db) {
  const rows = (await db.query(
    `SELECT a.indicator_code, a.indicator_name, a.value::float8 AS value, a.unit, a.period, a.as_of, a.source_id, a.source_url
     FROM econ.aggregate_stats a JOIN econ.sources s ON s.source_id = a.source_id AND s.redistribution_allowed
     WHERE a.scope = 'national' AND a.indicator_code LIKE 'WB:%' ORDER BY a.indicator_code, a.as_of DESC`)).rows;
  const out: Array<{ indicator_code: string; indicator_name: string; unit: string | null; period: string; value: number; source_id: string; source_url: string; series: Array<{ period: string; value: number }> }> = [];
  for (const r of rows) {
    const cur = out.find((o) => o.indicator_code === r.indicator_code);
    if (cur) { cur.series.push({ period: r.period, value: r.value }); continue; }
    out.push({ indicator_code: r.indicator_code, indicator_name: r.indicator_name, unit: r.unit, period: r.period, value: r.value, source_id: r.source_id, source_url: r.source_url, series: [{ period: r.period, value: r.value }] });
  }
  const order = Object.keys(WB_INDICATORS).map((c) => `WB:${c}`);
  return out.sort((a, b) => order.indexOf(a.indicator_code) - order.indexOf(b.indicator_code));
}

export async function investProvinceDetail(db: Db, id: string, q: Query) {
  const { edition, lang, fallback } = editionOf(q);
  const p = (await db.query(`SELECT province_id AS id, province_name AS name, province_type, merger_note, effective_date FROM econ.admin_areas WHERE province_id = $1`, [id])).rows[0];
  if (!p) throw new HttpError(404, 'Không có tỉnh/thành này');
  const [named] = await attachLocalNames(db, 'admin_areas', [p], fallback);
  const indicators = (await db.query(
    `SELECT indicator_code, indicator_name, value, unit, as_of, period, source_id, source_url, collected_at
     FROM econ.v_latest_aggregate WHERE scope = 'province' AND province_id = $1 ORDER BY indicator_code`, [id])).rows;
  const assets = (await db.query(
    `SELECT id, name, asset_type, subtype, display_class, legal_status, operating_status, area_ha_established, verification_status,
            (geom IS NOT NULL) AS has_point
     FROM econ.v_map_industrial WHERE app.vn_ascii(province_name_current) = app.vn_ascii($1) ORDER BY asset_type, name`, [p.name])).rows;
  const assetsNamed = await attachLocalNames(db, 'industrial_assets', assets, fallback);
  // Sản phẩm OCOP đang có trong CSDL của tỉnh, kèm ngành chuẩn hoá — để nhà đầu tư lọc theo ngành.
  // Đây là danh sách bản ghi có nguồn, không phải số liệu thống kê chính thức (số chính thức nằm ở indicators).
  const products = (await db.query(
    `SELECT p.id, p.product_name, p.product_group, p.sector_code, p.star_rating, p.public_status, p.valid_until,
            p.verification_status, p.source_id, p.source_url, p.entity_id, e.display_name AS entity_name, e.entity_type,
            (m.id IS NOT NULL) AS has_point,
            -- Phần tự khai (doanh nghiệp tự cung cấp): mô tả đa ngữ của sản phẩm và nhu cầu hợp tác của chủ thể.
            CASE WHEN NOT pp.hidden THEN pp.description END AS profile_description,
            CASE WHEN NOT ep.hidden THEN ep.seeking END AS entity_seeking
     FROM econ.v_ocop_products_public p
     JOIN econ.ocop_entities e ON e.id = p.entity_id AND e.verification_status <> 'rejected' AND e.merged_into IS NULL
     LEFT JOIN econ.v_map_ocop_entities m ON m.id = p.entity_id
     LEFT JOIN econ.product_profiles pp ON pp.product_id = p.id
     LEFT JOIN econ.entity_profiles ep ON ep.entity_id = p.entity_id
     WHERE app.vn_ascii(e.province_name_current) = app.vn_ascii($1)
     ORDER BY p.public_status = 'valid' DESC, p.star_rating DESC NULLS LAST, p.product_name LIMIT 500`, [p.name])).rows;
  const sectorCounts: Record<string, { products: number; entities: number }> = {};
  const ents = new Map<string, Set<string>>();
  for (const r of products) {
    const k = r.sector_code ?? 'unclassified';
    sectorCounts[k] ??= { products: 0, entities: 0 };
    sectorCounts[k].products++;
    const set = ents.get(k) ?? new Set<string>(); set.add(r.entity_id); ents.set(k, set);
  }
  for (const [k, set] of ents) sectorCounts[k].entities = set.size;
  const legacy = await legacyStats(db, id);
  return {
    edition, lang, province: named, indicators, industrial: assetsNamed,
    ocop_products: products, ocop_sectors: sectorCounts, legacy_stats: legacy,
    sources: await attributions(db, [...new Set([...indicators.map((i) => i.source_id), ...products.map((r) => r.source_id), ...legacy.map((l) => l.source_id)])]),
  };
}

export async function attributions(db: Db, ids: string[]) {
  if (!ids.length) return [];
  return (await db.query(
    `SELECT source_id, source_name, source_owner, source_url, attribution, license_status, last_accessed_at
     FROM econ.sources WHERE source_id = ANY($1) ORDER BY source_id`, [ids])).rows;
}

/** Đích của yêu cầu phải tồn tại và đang công khai. */
export async function assertInquiryTarget(db: Db, type: 'province' | 'industrial_asset', id: string): Promise<string> {
  const r = type === 'province'
    ? await db.query(`SELECT province_name AS name FROM econ.admin_areas WHERE province_id = $1`, [id])
    : await db.query(`SELECT name FROM econ.v_map_industrial WHERE id = $1`, [id]);
  if (!r.rows[0]) throw new HttpError(400, 'Địa phương/khu được chọn không tồn tại hoặc chưa công khai');
  return r.rows[0].name;
}

/**
 * Thống kê theo địa giới cũ của các tỉnh cũ hợp thành tỉnh mới (Cục Thống kê). Mỗi chỉ tiêu: năm mới nhất có số liệu
 * cho tỉnh này, từng thành phần giữ riêng giá trị — KHÔNG cộng dồn.
 */
export async function legacyStats(db: Db, provinceId: string) {
  const rows = (await db.query(
    `WITH r AS (
       SELECT l.*, max(l.year) OVER (PARTITION BY l.indicator_code) AS latest
       FROM econ.legacy_area_stats l JOIN econ.sources s ON s.source_id = l.source_id AND s.redistribution_allowed
       WHERE l.province_id = $1 AND l.area_kind = 'province')
     SELECT indicator_code, indicator_name, unit, year, period_label, data_status, legacy_area, value::float8 AS value, source_id, source_url, source_updated
     FROM r WHERE year = latest ORDER BY indicator_code, legacy_area`, [provinceId])).rows;
  const out: Array<{ indicator_code: string; indicator_name: string; unit: string | null; year: number; period_label: string; data_status: string;
    source_id: string; source_url: string; source_updated: string | null; parts: Array<{ legacy_area: string; value: number }> }> = [];
  for (const r of rows) {
    let g = out.find((o) => o.indicator_code === r.indicator_code);
    if (!g) { g = { indicator_code: r.indicator_code, indicator_name: r.indicator_name, unit: r.unit, year: r.year, period_label: r.period_label, data_status: r.data_status, source_id: r.source_id, source_url: r.source_url, source_updated: r.source_updated, parts: [] }; out.push(g); }
    g.parts.push({ legacy_area: r.legacy_area, value: r.value });
  }
  return out;
}
