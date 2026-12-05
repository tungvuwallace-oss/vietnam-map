// Truy vấn đọc cho lớp bản đồ kinh tế — dùng chung giữa API và CLI xuất dữ liệu.

import { LEGAL_STATUSES, OPERATING_STATUSES, VERIFICATION_STATUSES, ENTITY_TYPES, CERTIFICATION_STATUSES, BOUNDARY_TYPES, OCOP_SECTORS, matchOcopSectors, normalizeQuery } from '@vnmap/core';
import type { Db } from '../db.ts';
import { HttpError, Where, list, num, spatialFilters, limit, type Query } from '../params.ts';
import { attachLocalNames, editionOf } from '../invest/queries.ts';
import { entityProfile, productProfiles, publicEntityProfile, publicProductProfile } from '../biz/profiles.ts';

const DISPLAY = ['operating', 'partially_operating', 'under_construction', 'established', 'planned', 'inactive', 'unknown'] as const;

export interface FeatureCollection {
  type: 'FeatureCollection';
  features: Array<{ type: 'Feature'; id: string; geometry: unknown; properties: Record<string, unknown> }>;
  meta?: Record<string, unknown>;
}

function toFC(rows: any[], meta?: Record<string, unknown>): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: rows.map(({ geometry, ...p }) => ({ type: 'Feature', id: p.id, geometry, properties: p })),
    ...(meta ? { meta } : {}),
  };
}

export async function ocopEntitiesFC(db: Db, q: Query): Promise<FeatureCollection> {
  const w = new Where();
  spatialFilters(w, q, 'geom', { provinceCol: 'province_name_current', communeCol: 'commune_name_current' });
  const types = list(q, 'entity_type', ENTITY_TYPES);
  if (types) w.add('entity_type = ANY(?)', types);
  const ver = list(q, 'verification', VERIFICATION_STATUSES);
  if (ver) w.add('verification_status = ANY(?)', ver);
  const rating = num(q, 'rating', { min: 3, max: 5 });
  if (rating !== undefined) w.add('max_star >= ?', rating);
  if (q.has_valid_products === 'true') w.add('products_valid > 0');
  const sectors = list(q, 'sector', OCOP_SECTORS);
  if (sectors) w.add('sectors && ?::text[]', sectors);
  const lim = limit(q, 5000, 20000);
  const rows = (await db.query(
    `SELECT id, display_name AS name, entity_type, province_name_current AS province, commune_name_current AS commune,
            products_valid, max_star, sectors, product_names, verification_status, geocode_precision, last_verified_at,
            location_source, has_profile, ST_AsGeoJSON(geom, 6)::json AS geometry
     FROM econ.v_map_ocop_entities ${w} ORDER BY id LIMIT ${lim}`, w.params)).rows;
  return toFC(rows, { layer: 'ocop_entities', count: rows.length, truncated: rows.length === lim });
}

export async function ocopProducts(db: Db, q: Query) {
  const w = new Where();
  w.add('e.verification_status <> ?', 'rejected');
  w.add('e.merged_into IS NULL');
  if (q.province) w.add('app.vn_ascii(e.province_name_current) = app.vn_ascii(?)', q.province);
  const rating = num(q, 'rating', { min: 3, max: 5 });
  if (rating !== undefined) w.add('p.star_rating >= ?', rating);
  const status = list(q, 'status', CERTIFICATION_STATUSES);
  if (status) w.add('p.public_status = ANY(?)', status);
  if (q.group) w.add('p.product_group = ?', q.group);
  const sectors = list(q, 'sector', OCOP_SECTORS);
  if (sectors) w.add('p.sector_code = ANY(?)', sectors);
  if (q.entity_id) w.add('p.entity_id = ?', q.entity_id);
  const ver = list(q, 'verification', VERIFICATION_STATUSES);
  if (ver) w.add('p.verification_status = ANY(?)', ver);
  if (q.bbox || q.radius_m) {
    spatialFilters(w, { bbox: q.bbox, radius_m: q.radius_m, lat: q.lat, lng: q.lng }, 'm.geom', { provinceCol: 'e.province_name_current', communeCol: 'e.commune_name_current' });
  }
  const lim = limit(q, 500, 5000);
  const rows = (await db.query(
    `SELECT p.id, p.product_name, p.product_group, p.sector_code, p.star_rating, p.public_status, p.valid_until, p.recognition_decision_no,
            p.verification_status, p.entity_id, e.display_name AS entity_name, e.province_name_current AS province,
            (m.id IS NOT NULL) AS has_point, ST_Y(m.geom) AS lat, ST_X(m.geom) AS lng
     FROM econ.v_ocop_products_public p
     JOIN econ.ocop_entities e ON e.id = p.entity_id
     LEFT JOIN econ.v_map_ocop_entities m ON m.id = p.entity_id
     ${w} ORDER BY p.star_rating DESC NULLS LAST, p.product_name LIMIT ${lim}`, w.params)).rows;
  return { results: rows, count: rows.length };
}

export async function industrialFC(db: Db, q: Query, assetType: 'industrial_park' | 'industrial_cluster'): Promise<FeatureCollection> {
  const w = new Where();
  w.add('asset_type = ?', assetType);
  spatialFilters(w, q, 'geom', { provinceCol: 'province_name_current', communeCol: 'commune_name_current' });
  const legal = list(q, 'legal_status', LEGAL_STATUSES);
  if (legal) w.add('legal_status = ANY(?)', legal);
  const op = list(q, 'operating_status', OPERATING_STATUSES);
  if (op) w.add('operating_status = ANY(?)', op);
  const disp = list(q, 'display', DISPLAY);
  if (disp) w.add('display_class = ANY(?)', disp);
  const cat = list(q, 'category');
  if (cat) w.add('subtype = ANY(?)', cat);
  const ver = list(q, 'verification', VERIFICATION_STATUSES);
  if (ver) w.add('verification_status = ANY(?)', ver);
  const lim = limit(q, 5000, 20000);
  const rows = (await db.query(
    `SELECT id, name, asset_type, subtype, province_name_current AS province, commune_name_current AS commune,
            legal_status, operating_status, display_class, area_ha_planned, area_ha_established,
            occupancy_rate_pct, occupancy_as_of, verification_status, last_verified_at,
            ST_AsGeoJSON(geom, 6)::json AS geometry
     FROM econ.v_map_industrial ${w} ORDER BY id LIMIT ${lim}`, w.params)).rows;
  if (q.lang || q.edition) return toFC(await attachLocalNames(db, 'industrial_assets', rows, editionOf(q).fallback), { layer: assetType, count: rows.length, truncated: rows.length === lim });
  return toFC(rows, { layer: assetType, count: rows.length, truncated: rows.length === lim });
}

export async function industrialBoundariesFC(db: Db, q: Query): Promise<FeatureCollection> {
  const w = new Where();
  spatialFilters(w, { bbox: q.bbox }, 'geom', { provinceCol: 'name', communeCol: 'name' });
  const bt = list(q, 'boundary_type', BOUNDARY_TYPES);
  if (bt) w.add('boundary_type = ANY(?)', bt);
  const at = list(q, 'asset_type', ['industrial_park', 'industrial_cluster']);
  if (at) w.add('asset_type = ANY(?)', at);
  if (q.asset_id) w.add('asset_id = ?', q.asset_id);
  const zoom = num(q, 'zoom', { min: 0, max: 24, def: 14 })!;
  // Đơn giản hoá theo mức zoom để giảm dung lượng (độ/pixel xấp xỉ).
  const tol = zoom >= 14 ? 0 : 360 / (256 * 2 ** zoom) / 2;
  const lim = limit(q, 2000, 10000);
  const geom = tol > 0 ? `ST_SimplifyPreserveTopology(geom, ${tol})` : 'geom';
  const rows = (await db.query(
    `SELECT id, asset_id, asset_type, name, boundary_type, display_class, verification_status,
            ST_AsGeoJSON(${geom}, 6)::json AS geometry
     FROM econ.v_map_industrial_boundaries ${w} ORDER BY id LIMIT ${lim}`, w.params)).rows;
  return toFC(rows, { layer: 'industrial_boundaries', count: rows.length });
}

const PROVENANCE_COLS = `verification_status, source_id, source_url, source_title, collected_at, last_verified_at, verification_notes`;

async function sourceOf(db: Db, sourceId: string | null) {
  if (!sourceId) return null;
  return (await db.query(`SELECT source_id, source_owner, source_name, source_url, source_type, license_or_terms, last_accessed_at FROM econ.sources WHERE source_id = $1`, [sourceId])).rows[0] ?? null;
}

export async function ocopEntityDetail(db: Db, id: string) {
  const e = (await db.query(
    `SELECT id, entity_type, legal_name, display_name, tax_id, address_current, address_source, province_name_current, commune_name_current,
            website, public_phone, record_status, merged_into, geocode_precision, source_document_number, source_published_at, ${PROVENANCE_COLS},
            ST_AsGeoJSON(geom, 6)::json AS geometry,
            (geom IS NOT NULL AND geocode_precision IN ('rooftop','parcel','street')) AS point_published
     FROM econ.ocop_entities WHERE id = $1 AND verification_status <> 'rejected'`, [id])).rows[0];
  if (!e) throw new HttpError(404, 'Không tìm thấy chủ thể OCOP');
  if (e.merged_into) return { redirect: e.merged_into };
  if (!e.point_published) e.geometry = null;
  // Hồ sơ tự khai (đã duyệt quyền quản lý): luôn gắn nhãn "doanh nghiệp tự cung cấp", tách khỏi dữ liệu chính thức.
  const profile = publicEntityProfile(await entityProfile(db, id));
  e.location_source = e.point_published ? 'official' : null;
  if (!e.point_published && profile?.location) {
    e.geometry = { type: 'Point', coordinates: [profile.location.lng, profile.location.lat] };
    e.location_source = 'self_declared';
  }
  const products = (await db.query(
    `SELECT id, product_name, product_group, sector_code, product_description, star_rating, recognition_decision_no, recognition_date, valid_until,
            certification_status, public_status, product_image_url, ${PROVENANCE_COLS}
     FROM econ.v_ocop_products_public WHERE entity_id = $1 ORDER BY public_status = 'valid' DESC, star_rating DESC NULLS LAST`, [id])).rows;
  const locations = (await db.query(
    `SELECT id, location_type, name, address_current, is_publicly_visitible, record_status, geocode_precision, ${PROVENANCE_COLS},
            CASE WHEN geocode_precision IN ('rooftop','parcel','street') THEN ST_AsGeoJSON(geom, 6)::json END AS geometry
     FROM econ.ocop_locations WHERE entity_id = $1 AND verification_status <> 'rejected'`, [id])).rows;
  e.sectors = [...new Set(products.map((p: any) => p.sector_code).filter(Boolean))].sort();
  const pp = await productProfiles(db, products.map((p: any) => p.id));
  for (const p of products) p.profile = publicProductProfile(pp.get(p.id));
  const managed = (await db.query(`SELECT EXISTS (SELECT 1 FROM econ.entity_claims WHERE entity_id = $1 AND status = 'approved') AS m`, [id])).rows[0].m;
  return { entity: e, products, locations, profile, managed_by_owner: managed, source: await sourceOf(db, e.source_id) };
}

export async function industrialDetail(db: Db, id: string, q: Query = {}) {
  const a = (await db.query(
    `SELECT id, asset_type, subtype, name, province_name_current, commune_name_current, address_source, legal_status, operating_status,
            econ.industrial_display(legal_status, operating_status) AS display_class,
            area_ha_planned, area_ha_established, area_ha_operating, occupancy_rate_pct, occupancy_as_of, infrastructure_developer,
            decision_no, decision_date, boundary_type, website, merged_into, ${PROVENANCE_COLS},
            ST_AsGeoJSON(centroid, 6)::json AS geometry
     FROM econ.industrial_assets WHERE id = $1 AND verification_status <> 'rejected'`, [id])).rows[0];
  if (!a) throw new HttpError(404, 'Không tìm thấy khu/cụm công nghiệp');
  if (a.merged_into) return { redirect: a.merged_into };
  const boundaries = (await db.query(
    `SELECT id, boundary_type, verification_status, source_id, source_url, source_document_number, collected_at, last_verified_at,
            round((ST_Area(geom::geography) / 10000)::numeric, 1) AS area_ha_computed
     FROM econ.industrial_boundaries WHERE asset_id = $1 AND verification_status <> 'rejected' ORDER BY boundary_type`, [id])).rows;
  const docs = (await db.query(
    `SELECT document_no, title, effective_from, econ.legal_document_in_force(document_no) AS in_force FROM econ.legal_documents
     WHERE $1 = 'industrial_cluster' AND document_no IN ('14/2024/TT-BCT', '69/2026/TT-BCT') ORDER BY effective_from`, [a.asset_type])).rows;
  const [named] = await attachLocalNames(db, 'industrial_assets', [a], editionOf(q).fallback);
  return { asset: named, boundaries, legal_basis: docs, source: await sourceOf(db, a.source_id) };
}

export async function econSearch(db: Db, q: Query) {
  const text = (q.q ?? '').trim();
  if (text.length < 2) throw new HttpError(400, 'Nhập ít nhất 2 ký tự');
  const norm = normalizeQuery(text);
  const like = `%${norm.replace(/[%_\\]/g, '\\$&')}%`;
  const lim = num(q, 'limit', { min: 1, max: 50, def: 20 })!;
  const rows = (await db.query(
    `(SELECT 'ocop_entity' AS type, e.id, e.display_name AS name, e.province_name_current AS province, e.verification_status,
             (m.id IS NOT NULL) AS has_point, ST_Y(m.geom) AS lat, ST_X(m.geom) AS lng, similarity(app.vn_ascii(e.display_name), $1) AS score, e.id AS entity_id
      FROM econ.ocop_entities e LEFT JOIN econ.v_map_ocop_entities m ON m.id = e.id
      WHERE e.verification_status <> 'rejected' AND e.merged_into IS NULL AND app.vn_ascii(e.display_name) LIKE $2)
     UNION ALL
     (SELECT 'ocop_product', p.id, p.product_name, e.province_name_current, p.verification_status,
             (m.id IS NOT NULL), ST_Y(m.geom), ST_X(m.geom), similarity(app.vn_ascii(p.product_name), $1), p.entity_id
      FROM econ.v_ocop_products_public p JOIN econ.ocop_entities e ON e.id = p.entity_id LEFT JOIN econ.v_map_ocop_entities m ON m.id = p.entity_id
      WHERE e.merged_into IS NULL AND app.vn_ascii(p.product_name) LIKE $2)
     UNION ALL
     (SELECT 'ocop_entity', e.id, e.display_name, e.province_name_current, e.verification_status,
             (m.id IS NOT NULL), ST_Y(m.geom), ST_X(m.geom), 0.25::real, e.id
      FROM econ.entity_profiles pr JOIN econ.ocop_entities e ON e.id = pr.entity_id LEFT JOIN econ.v_map_ocop_entities m ON m.id = e.id
      WHERE NOT pr.hidden AND e.verification_status <> 'rejected' AND e.merged_into IS NULL
        AND app.vn_ascii(e.display_name) NOT LIKE $2
        AND app.vn_ascii(concat_ws(' ', pr.description::text, pr.cooperation_note::text, array_to_string(pr.certifications, ' '))) LIKE $2)
     UNION ALL
     (SELECT a.asset_type, a.id, a.name, a.province_name_current, a.verification_status,
             (a.centroid IS NOT NULL), ST_Y(a.centroid), ST_X(a.centroid), similarity(app.vn_ascii(a.name), $1), NULL
      FROM econ.industrial_assets a
      WHERE a.verification_status <> 'rejected' AND a.merged_into IS NULL AND app.vn_ascii(a.name) LIKE $2)
     ORDER BY score DESC LIMIT $3`, [norm, like, lim])).rows;
  // Tìm theo ngành bằng mọi ngôn ngữ ("food", "食品", "가구"…): trả thêm chủ thể có sản phẩm thuộc ngành đó.
  const sectors = matchOcopSectors(text);
  if (sectors.length) {
    const seen = new Set(rows.filter((r) => r.type === 'ocop_entity').map((r) => r.id));
    const bySector = (await db.query(
      `SELECT 'ocop_entity' AS type, e.id, e.display_name AS name, e.province_name_current AS province, e.verification_status,
              (m.id IS NOT NULL) AS has_point, ST_Y(m.geom) AS lat, ST_X(m.geom) AS lng, 0.3::real AS score, e.id AS entity_id,
              array_agg(DISTINCT p.sector_code) AS sectors
       FROM econ.ocop_entities e
       JOIN econ.v_ocop_products_public p ON p.entity_id = e.id AND p.sector_code = ANY($1)
       LEFT JOIN econ.v_map_ocop_entities m ON m.id = e.id
       WHERE e.verification_status <> 'rejected' AND e.merged_into IS NULL
       GROUP BY e.id, m.id, m.geom
       ORDER BY (m.id IS NOT NULL) DESC, max(p.star_rating) DESC NULLS LAST, e.display_name LIMIT $2`, [sectors, lim])).rows;
    rows.push(...bySector.filter((r) => !seen.has(r.id)).slice(0, Math.max(0, lim - rows.length)));
  }
  return { results: rows, matched_sectors: sectors };
}

export async function coverage(db: Db) {
  const provinces = (await db.query(`SELECT * FROM econ.v_coverage_by_province ORDER BY province_name`)).rows;
  const unmatched = (await db.query(
    `SELECT 'ocop_entities' AS table_name, coalesce(province_name_current, '(trống)') AS province, count(*)::int AS n FROM econ.ocop_entities
     WHERE verification_status <> 'rejected' AND merged_into IS NULL
       AND NOT EXISTS (SELECT 1 FROM econ.admin_areas a WHERE a.province_name_ascii = app.vn_ascii(province_name_current)) GROUP BY 2
     UNION ALL
     SELECT 'industrial_assets', coalesce(province_name_current, '(trống)'), count(*)::int FROM econ.industrial_assets
     WHERE verification_status <> 'rejected' AND merged_into IS NULL
       AND NOT EXISTS (SELECT 1 FROM econ.admin_areas a WHERE a.province_name_ascii = app.vn_ascii(province_name_current)) GROUP BY 2`)).rows;
  const sources = (await db.query(
    `SELECT s.source_id, s.source_name, s.source_owner, s.source_type, s.last_accessed_at, s.update_frequency,
            (SELECT max(collected_at) FROM (
               SELECT collected_at FROM econ.ocop_entities WHERE source_id = s.source_id
               UNION ALL SELECT collected_at FROM econ.ocop_products WHERE source_id = s.source_id
               UNION ALL SELECT collected_at FROM econ.industrial_assets WHERE source_id = s.source_id) x) AS last_collected_at,
            (SELECT count(*)::int FROM econ.ocop_entities WHERE source_id = s.source_id)
              + (SELECT count(*)::int FROM econ.ocop_products WHERE source_id = s.source_id)
              + (SELECT count(*)::int FROM econ.industrial_assets WHERE source_id = s.source_id) AS records
     FROM econ.sources s ORDER BY s.source_id`)).rows;
  const stats = (await db.query(
    `SELECT indicator_code, indicator_name, scope, province_id, value, unit, as_of, source_id, source_url FROM econ.aggregate_stats ORDER BY as_of DESC, indicator_code`)).rows;
  const batches = (await db.query(
    `SELECT id, kind, file_name, status, rows_total, rows_valid, rows_invalid, rows_warning, imported_by, created_at, published_at
     FROM econ.import_batches ORDER BY id DESC LIMIT 20`)).rows;
  const review = (await db.query(`SELECT item_type, count(*)::int AS n FROM econ.review_items WHERE status = 'open' GROUP BY 1`)).rows;
  const missing = provinces.filter((p) => p.ocop_entities + p.industrial_parks + p.industrial_clusters === 0).map((p) => p.province_name);
  return {
    generated_at: new Date().toISOString(),
    totals: {
      provinces: provinces.length,
      provinces_without_data: missing.length,
      ocop_entities: sum(provinces, 'ocop_entities'),
      ocop_entities_without_point: sum(provinces, 'ocop_entities_without_point'),
      ocop_products_valid: sum(provinces, 'ocop_products_valid'),
      ocop_products_expired: sum(provinces, 'ocop_products_expired'),
      industrial_parks: sum(provinces, 'industrial_parks'),
      industrial_clusters: sum(provinces, 'industrial_clusters'),
      industrial_without_point: sum(provinces, 'industrial_without_point'),
    },
    provinces, missing_provinces: missing, unmatched_provinces: unmatched,
    sources, aggregate_stats: stats, recent_batches: batches,
    open_review: Object.fromEntries(review.map((r) => [r.item_type, r.n])),
  };
}

function sum(rows: any[], k: string): number {
  return rows.reduce((s, r) => s + Number(r[k] ?? 0), 0);
}
