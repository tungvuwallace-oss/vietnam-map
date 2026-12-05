// Xuất dữ liệu đã xuất bản ra GeoJSON/CSV cho frontend, đối tác, hoặc lưu trữ.

import { toCsv } from '@vnmap/core';
import type { Db } from '../db.ts';
import { ocopEntitiesFC, industrialFC, industrialBoundariesFC, ocopProducts, coverage, type FeatureCollection } from './queries.ts';

export const EXPORT_LAYERS = ['ocop-entities', 'ocop-products', 'industrial-parks', 'industrial-clusters', 'industrial-boundaries', 'coverage', 'missing-coordinates'] as const;
export type ExportLayer = (typeof EXPORT_LAYERS)[number];

const ALL = { limit: '20000' };

export async function exportGeoJSON(db: Db, layer: ExportLayer): Promise<FeatureCollection | null> {
  switch (layer) {
    case 'ocop-entities': return ocopEntitiesFC(db, ALL);
    case 'industrial-parks': return industrialFC(db, ALL, 'industrial_park');
    case 'industrial-clusters': return industrialFC(db, ALL, 'industrial_cluster');
    case 'industrial-boundaries': return industrialBoundariesFC(db, { limit: '10000' });
    default: return null;
  }
}

function fcToRows(fc: FeatureCollection) {
  return fc.features.map((f) => {
    const g = f.geometry as { type: string; coordinates: [number, number] } | null;
    return { ...f.properties, longitude: g?.type === 'Point' ? g.coordinates[0] : null, latitude: g?.type === 'Point' ? g.coordinates[1] : null };
  });
}

export async function exportCsv(db: Db, layer: ExportLayer): Promise<string> {
  let rows: Array<Record<string, unknown>>;
  if (layer === 'ocop-products') rows = (await ocopProducts(db, { limit: '5000' })).results;
  else if (layer === 'coverage') rows = (await coverage(db)).provinces;
  else if (layer === 'missing-coordinates') rows = await missingCoordinates(db);
  else if (layer === 'industrial-boundaries') {
    rows = (await industrialBoundariesFC(db, { limit: '10000' })).features.map((f) => ({ ...f.properties, geometry: JSON.stringify(f.geometry) }));
  } else rows = fcToRows((await exportGeoJSON(db, layer))!);
  const headers = rows.length ? Object.keys(rows[0]!) : ['(trống)'];
  return toCsv(headers, rows);
}

/** Bản ghi chưa lên được lớp điểm (thiếu toạ độ hoặc toạ độ chỉ ở mức tâm xã/huyện) — danh sách việc cần geocode/xác minh. */
export async function missingCoordinates(db: Db) {
  return (await db.query(
    `SELECT 'ocop_entity' AS type, id, display_name AS name, province_name_current AS province, commune_name_current AS commune,
            coalesce(address_source, address_current) AS address, latitude, longitude, geocode_precision, verification_status, source_url
     FROM econ.ocop_entities
     WHERE verification_status <> 'rejected' AND merged_into IS NULL
       AND (geom IS NULL OR geocode_precision IS NULL OR geocode_precision NOT IN ('rooftop','parcel','street'))
     UNION ALL
     SELECT asset_type, id, name, province_name_current, commune_name_current, address_source, latitude, longitude, NULL, verification_status, source_url
     FROM econ.industrial_assets WHERE verification_status <> 'rejected' AND merged_into IS NULL AND centroid IS NULL
     ORDER BY province, type, name`)).rows;
}
