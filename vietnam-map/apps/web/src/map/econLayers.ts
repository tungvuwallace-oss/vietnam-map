// Lớp bản đồ OCOP / KCN / CCN trên MapLibre.
//  - Điểm: gom cụm ở zoom thấp (cluster), tách điểm từ zoom 11.
//  - Ranh giới KCN/CCN: chỉ tải từ zoom 11 theo khung nhìn; quy hoạch = nét đứt không tô, thực tế = tô màu.
//  - Khu "quy hoạch" vẽ vòng rỗng, nhạt — không bao giờ giống khu đang hoạt động.
//  - Chỉ vẽ bản ghi từ API (đã lọc toạ độ đủ chính xác); không vẽ số liệu tổng hợp tỉnh thành điểm.

import { i18nQuery } from '../i18n';
import type { Map as MlMap, GeoJSONSource, ExpressionSpecification } from 'maplibre-gl';
import { econApi } from '../econApi';

export type EconLayerKey = 'ocop' | 'parks' | 'clusters';

export const LAYER_INFO: Record<EconLayerKey, { label: string; color: string; endpoint: string }> = {
  ocop: { label: 'Chủ thể OCOP', color: '#2e7d32', endpoint: '/api/map/ocop/entities' },
  parks: { label: 'Khu công nghiệp (KCN)', color: '#6a1b9a', endpoint: '/api/map/industrial-parks' },
  clusters: { label: 'Cụm công nghiệp (CCN)', color: '#c75b12', endpoint: '/api/map/industrial-clusters' },
};

const EMPTY = { type: 'FeatureCollection' as const, features: [] };
export const BOUNDARY_MINZOOM = 11;

const isPlanned: ExpressionSpecification = ['==', ['get', 'display_class'], 'planned'];
const isInactive: ExpressionSpecification = ['in', ['get', 'display_class'], ['literal', ['inactive', 'unknown']]];

export function addEconLayers(map: MlMap) {
  map.addSource('econ-boundaries', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'econ-boundary-fill', type: 'fill', source: 'econ-boundaries', minzoom: BOUNDARY_MINZOOM,
    filter: ['!=', ['get', 'boundary_type'], 'planned_boundary'],
    paint: { 'fill-color': ['match', ['get', 'asset_type'], 'industrial_park', LAYER_INFO.parks.color, LAYER_INFO.clusters.color], 'fill-opacity': 0.15 } });
  map.addLayer({ id: 'econ-boundary-actual', type: 'line', source: 'econ-boundaries', minzoom: BOUNDARY_MINZOOM,
    filter: ['!=', ['get', 'boundary_type'], 'planned_boundary'],
    paint: { 'line-color': ['match', ['get', 'asset_type'], 'industrial_park', LAYER_INFO.parks.color, LAYER_INFO.clusters.color], 'line-width': 2 } });
  map.addLayer({ id: 'econ-boundary-planned', type: 'line', source: 'econ-boundaries', minzoom: BOUNDARY_MINZOOM,
    filter: ['==', ['get', 'boundary_type'], 'planned_boundary'],
    paint: { 'line-color': ['match', ['get', 'asset_type'], 'industrial_park', LAYER_INFO.parks.color, LAYER_INFO.clusters.color],
      'line-width': 1.6, 'line-dasharray': [2, 2], 'line-opacity': 0.8 } });

  for (const key of Object.keys(LAYER_INFO) as EconLayerKey[]) {
    const color = LAYER_INFO[key].color;
    map.addSource(`econ-${key}`, { type: 'geojson', data: EMPTY, cluster: true, clusterMaxZoom: 10, clusterRadius: 45 });
    map.addLayer({ id: `econ-${key}-cluster`, type: 'circle', source: `econ-${key}`, filter: ['has', 'point_count'],
      paint: { 'circle-color': color, 'circle-opacity': 0.8, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2,
        'circle-radius': ['step', ['get', 'point_count'], 13, 20, 17, 100, 22, 500, 28] } });
    map.addLayer({ id: `econ-${key}-count`, type: 'symbol', source: `econ-${key}`, filter: ['has', 'point_count'],
      layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Medium'], 'text-size': 12 },
      paint: { 'text-color': '#fff' } });
    map.addLayer({ id: `econ-${key}-point`, type: 'circle', source: `econ-${key}`, filter: ['!', ['has', 'point_count']],
      paint: key === 'ocop'
        ? { 'circle-color': ['match', ['coalesce', ['get', 'max_star'], 0], 5, '#b8860b', 4, '#2e7d32', 3, '#66a96a', '#9e9e9e'],
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 4, 14, 8], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 }
        : { 'circle-color': ['case', isPlanned, '#ffffff', isInactive, '#bdbdbd', ['==', ['get', 'display_class'], 'under_construction'], '#ffcc80', color],
            'circle-stroke-color': ['case', isInactive, '#757575', color],
            'circle-stroke-width': ['case', isPlanned, 2.5, 1.5],
            'circle-opacity': ['case', isPlanned, 0.85, 1],
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 5, 14, 10] } });
    map.addLayer({ id: `econ-${key}-label`, type: 'symbol', source: `econ-${key}`, filter: ['!', ['has', 'point_count']], minzoom: 12,
      layout: { 'text-field': ['coalesce', ['get', 'name_local'], ['get', 'name']], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-optional': true },
      paint: { 'text-color': '#333', 'text-halo-color': '#fff', 'text-halo-width': 1.2 } });
  }
}

export const POINT_LAYERS = (Object.keys(LAYER_INFO) as EconLayerKey[]).map((k) => `econ-${k}-point`);
export const CLUSTER_LAYERS = (Object.keys(LAYER_INFO) as EconLayerKey[]).map((k) => `econ-${k}-cluster`);

export function setEconVisibility(map: MlMap, key: EconLayerKey, visible: boolean) {
  for (const suffix of ['cluster', 'count', 'point', 'label']) {
    const id = `econ-${key}-${suffix}`;
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
  }
}

const loaded = new Set<EconLayerKey>();
let ocopAll: any = null;
let ocopSector: string | null = null;

function applyOcopFilter(fc: any) {
  if (!ocopSector) return fc;
  return { ...fc, features: fc.features.filter((f: any) => (f.properties.sectors ?? []).includes(ocopSector)) };
}

/** Lọc lớp OCOP theo ngành (phía trình duyệt, để số đếm cụm đúng). Trả về số điểm sau lọc, -1 nếu lớp chưa tải. */
export function setOcopSectorFilter(map: MlMap, sector: string | null): number {
  ocopSector = sector;
  const src = map.getSource('econ-ocop') as GeoJSONSource | undefined;
  if (!src || !ocopAll) return -1;
  const fc = applyOcopFilter(ocopAll);
  src.setData(fc);
  return fc.features.length;
}

/** Tải một lớp điểm (một lần — dữ liệu quốc gia đủ nhỏ để gom cụm phía trình duyệt). Trả về số điểm. */
export async function loadEconLayer(map: MlMap, key: EconLayerKey, force = false): Promise<number> {
  const src = map.getSource(`econ-${key}`) as GeoJSONSource | undefined;
  if (!src || (loaded.has(key) && !force)) return -1;
  // KCN/CCN kèm edition/lang để máy chủ trả tên đa ngữ (chỉ từ nguồn được phép công khai).
  const res = await fetch(econApi.url(`${LAYER_INFO[key].endpoint}?limit=20000${key === 'ocop' ? '' : `&${i18nQuery()}`}`));
  if (!res.ok) throw new Error(`Không tải được lớp ${LAYER_INFO[key].label}`);
  let fc = await res.json();
  if (key === 'ocop') { ocopAll = fc; fc = applyOcopFilter(fc); }
  src.setData(fc);
  loaded.add(key);
  return fc.features.length;
}

let boundaryCtrl: AbortController | null = null;

/** Tải ranh giới KCN/CCN trong khung nhìn (zoom ≥ 11) cho các lớp đang bật. */
export async function refreshBoundaries(map: MlMap, active: { parks: boolean; clusters: boolean }) {
  const src = map.getSource('econ-boundaries') as GeoJSONSource | undefined;
  if (!src) return;
  const types = [active.parks && 'industrial_park', active.clusters && 'industrial_cluster'].filter(Boolean);
  if (map.getZoom() < BOUNDARY_MINZOOM || types.length === 0) { src.setData(EMPTY); return; }
  const b = map.getBounds();
  const bbox = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map((n) => n.toFixed(5)).join(',');
  boundaryCtrl?.abort();
  boundaryCtrl = new AbortController();
  try {
    const res = await fetch(econApi.url(`/api/map/industrial-boundaries?bbox=${bbox}&asset_type=${types.join(',')}&zoom=${Math.floor(map.getZoom())}`), { signal: boundaryCtrl.signal });
    if (res.ok) src.setData(await res.json());
  } catch { /* huỷ do di chuyển bản đồ */ }
}

/** Phóng to vào cụm khi bấm. */
export async function zoomToCluster(map: MlMap, layerId: string, feature: any) {
  const key = layerId.replace(/^econ-|-cluster$/g, '');
  const src = map.getSource(`econ-${key}`) as GeoJSONSource;
  const zoom = await src.getClusterExpansionZoom(feature.properties.cluster_id);
  map.easeTo({ center: feature.geometry.coordinates, zoom });
}
