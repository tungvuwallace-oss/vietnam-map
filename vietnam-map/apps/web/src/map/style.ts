// Style MapLibre cho bản đồ nền PMTiles (schema OpenMapTiles do Planetiler build), nhãn theo ngôn ngữ giao diện (mặc định tiếng Việt).
// Quy tắc chủ quyền (xem pipeline/boundaries/README.md):
//  - ẩn mọi đường ranh giới OSM có disputed=1 hoặc maritime=1;
//  - ẩn nhãn biển/đảo OSM trong khung Biển Đông, thay bằng lớp sovereignty-labels.geojson do Vietnam Map kiểm soát.

import type { StyleSpecification, ExpressionSpecification } from 'maplibre-gl';

const TILES = import.meta.env.VITE_TILES_URL ?? 'http://localhost:8080/tiles/vietnam.pmtiles';
const BOUNDARIES = import.meta.env.VITE_BOUNDARIES_URL ?? 'http://localhost:8080/boundaries/sovereignty-labels.geojson';
// Glyph tự host (scripts/fetch-glyphs.sh, Noto Sans — SIL OFL). Không dùng CDN bên ngoài: glyph lỗi làm MapLibre
// bỏ cả tile GeoJSON chứa nhãn, khiến điểm OCOP/KCN/CCN biến mất. Có thể trỏ CDN riêng bằng VITE_GLYPHS_URL.
const GLYPHS = import.meta.env.VITE_GLYPHS_URL ?? new URL('fonts/{fontstack}/{range}.pbf', new URL(import.meta.env.BASE_URL, window.location.href)).href.replace(/%7B/g, '{').replace(/%7D/g, '}');

export type MapLang = 'vi' | 'en' | 'zh' | 'ja' | 'ko';

/** Một dòng: tên theo ngôn ngữ giao diện → tên tiếng Việt → tên gốc. Dùng cho nhãn chạy theo đường. */
export function lineName(lang: MapLang = 'vi'): ExpressionSpecification {
  if (lang === 'vi') return ['coalesce', ['get', 'name:vi'], ['get', 'name'], ['get', 'name:latin']];
  return ['coalesce', ['get', `name:${lang}`], ['get', 'name:vi'], ['get', 'name'], ['get', 'name:latin']];
}

/**
 * Nhãn điểm: với giao diện ngoại ngữ, nếu OSM có tên ngôn ngữ đó thì hiện thêm tên tiếng Việt nhỏ bên dưới
 * (để khớp biển báo, địa chỉ). Không có tên ngôn ngữ đó → chỉ hiện tên tiếng Việt; không tự dịch.
 */
export function pointName(lang: MapLang = 'vi'): ExpressionSpecification {
  if (lang === 'vi') return lineName('vi');
  const local = ['get', `name:${lang}`] as ExpressionSpecification;
  const vi = ['coalesce', ['get', 'name:vi'], ['get', 'name']] as ExpressionSpecification;
  return ['case',
    ['all', ['has', `name:${lang}`], ['!=', local, vi]],
    ['format', local, {}, '\n', {}, vi, { 'font-scale': 0.8 }],
    lineName(lang)];
}

/** Lớp nền dùng nhãn tên OSM: [id, kiểu nhãn]. Lớp chủ quyền không nằm ở đây — nhãn của nó do Vietnam Map kiểm soát. */
export const BASEMAP_LABEL_LAYERS: Array<[string, 'line' | 'point']> = [
  ['water-name', 'point'], ['road-name', 'line'], ['place-minor', 'point'], ['place-town', 'point'],
  ['place-city', 'point'], ['place-island', 'point'], ['place-country', 'point'],
];
const FONT = ['Noto Sans Regular'];
const FONT_BOLD = ['Noto Sans Medium'];

/** Khung Biển Đông: nhãn OSM ở đây bị ẩn, dùng nhãn riêng. */
const EAST_SEA: ExpressionSpecification = ['within', {
  type: 'Polygon',
  coordinates: [[[108.8, 6.0], [118.0, 6.0], [118.0, 21.0], [108.8, 21.0], [108.8, 6.0]]],
}];

export function buildStyle(lang: MapLang = 'vi'): StyleSpecification {
  const NAME = pointName(lang);
  return {
    version: 8,
    glyphs: GLYPHS,
    sources: {
      basemap: {
        type: 'vector',
        url: `pmtiles://${TILES}`,
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      },
      sovereignty: { type: 'geojson', data: BOUNDARIES },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#f4f1ea' } },
      { id: 'water', type: 'fill', source: 'basemap', 'source-layer': 'water', paint: { 'fill-color': '#aad3df' } },
      { id: 'landcover-wood', type: 'fill', source: 'basemap', 'source-layer': 'landcover', filter: ['in', ['get', 'class'], ['literal', ['wood', 'forest']]],
        paint: { 'fill-color': '#d6e8c6', 'fill-opacity': 0.7 } },
      { id: 'landcover-grass', type: 'fill', source: 'basemap', 'source-layer': 'landcover', filter: ['in', ['get', 'class'], ['literal', ['grass', 'farmland', 'wetland']]],
        paint: { 'fill-color': '#e4eccf', 'fill-opacity': 0.6 } },
      { id: 'landuse-residential', type: 'fill', source: 'basemap', 'source-layer': 'landuse', minzoom: 10,
        filter: ['in', ['get', 'class'], ['literal', ['residential', 'suburb', 'neighbourhood']]], paint: { 'fill-color': '#ece7e0' } },
      { id: 'landuse-industrial', type: 'fill', source: 'basemap', 'source-layer': 'landuse', minzoom: 10,
        filter: ['==', ['get', 'class'], 'industrial'], paint: { 'fill-color': '#ebe2ea' } },
      { id: 'park', type: 'fill', source: 'basemap', 'source-layer': 'park', paint: { 'fill-color': '#cfe8bf', 'fill-opacity': 0.6 } },
      { id: 'waterway', type: 'line', source: 'basemap', 'source-layer': 'waterway', minzoom: 8,
        paint: { 'line-color': '#aad3df', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.5, 14, 2] } },
      { id: 'building', type: 'fill', source: 'basemap', 'source-layer': 'building', minzoom: 14,
        paint: { 'fill-color': '#ddd6cc', 'fill-outline-color': '#cbc2b6' } },

      ...roads(),

      // Ranh giới hành chính: chỉ vẽ tỉnh (4) và quốc gia (2); bỏ đoạn tranh chấp / trên biển của OSM.
      { id: 'boundary-province', type: 'line', source: 'basemap', 'source-layer': 'boundary', minzoom: 5,
        filter: ['all', ['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1], ['!=', ['get', 'disputed'], 1]],
        paint: { 'line-color': '#9e9cab', 'line-dasharray': [3, 2], 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.6, 12, 1.5] } },
      { id: 'boundary-country', type: 'line', source: 'basemap', 'source-layer': 'boundary',
        filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1], ['!=', ['get', 'disputed'], 1]],
        paint: { 'line-color': '#8d7b9c', 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1, 10, 2.5] } },

      { id: 'water-name', type: 'symbol', source: 'basemap', 'source-layer': 'water_name',
        filter: ['!', EAST_SEA],
        layout: { 'text-field': NAME, 'text-font': ['Noto Sans Italic'], 'text-size': 12 },
        paint: { 'text-color': '#4a7fa0', 'text-halo-color': '#fff', 'text-halo-width': 1 } },
      { id: 'road-name', type: 'symbol', source: 'basemap', 'source-layer': 'transportation_name', minzoom: 13,
        layout: { 'symbol-placement': 'line', 'text-field': lineName(lang), 'text-font': FONT, 'text-size': 11 },
        paint: { 'text-color': '#555', 'text-halo-color': '#fff', 'text-halo-width': 1.2 } },
      { id: 'place-minor', type: 'symbol', source: 'basemap', 'source-layer': 'place', minzoom: 11,
        filter: ['all', ['in', ['get', 'class'], ['literal', ['village', 'suburb', 'quarter', 'neighbourhood', 'hamlet']]], ['!', EAST_SEA]],
        layout: { 'text-field': NAME, 'text-font': FONT, 'text-size': 11 },
        paint: { 'text-color': '#555', 'text-halo-color': '#fff', 'text-halo-width': 1.2 } },
      { id: 'place-town', type: 'symbol', source: 'basemap', 'source-layer': 'place', minzoom: 8,
        filter: ['all', ['==', ['get', 'class'], 'town'], ['!', EAST_SEA]],
        layout: { 'text-field': NAME, 'text-font': FONT, 'text-size': 13 },
        paint: { 'text-color': '#333', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } },
      { id: 'place-city', type: 'symbol', source: 'basemap', 'source-layer': 'place', minzoom: 4,
        filter: ['all', ['==', ['get', 'class'], 'city'], ['!', EAST_SEA]],
        layout: { 'text-field': NAME, 'text-font': FONT_BOLD, 'text-size': ['interpolate', ['linear'], ['zoom'], 4, 11, 10, 17] },
        paint: { 'text-color': '#222', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } },
      { id: 'place-island', type: 'symbol', source: 'basemap', 'source-layer': 'place', minzoom: 9,
        filter: ['all', ['in', ['get', 'class'], ['literal', ['island', 'islet']]], ['!', EAST_SEA]],
        layout: { 'text-field': NAME, 'text-font': FONT, 'text-size': 11 },
        paint: { 'text-color': '#555', 'text-halo-color': '#fff', 'text-halo-width': 1.2 } },
      { id: 'place-country', type: 'symbol', source: 'basemap', 'source-layer': 'place', maxzoom: 7,
        filter: ['==', ['get', 'class'], 'country'],
        layout: { 'text-field': NAME, 'text-font': FONT_BOLD, 'text-size': 14, 'text-transform': 'uppercase' },
        paint: { 'text-color': '#6b5b7b', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } },

      // Nhãn chủ quyền — luôn hiện, do Vietnam Map kiểm soát.
      { id: 'sovereignty-labels', type: 'symbol', source: 'sovereignty',
        layout: {
          'text-field': ['format', ['get', 'label'], {}, '\n', {}, ['coalesce', ['get', 'sublabel'], ''], { 'font-scale': 0.85 }],
          'text-font': FONT_BOLD, 'text-size': ['interpolate', ['linear'], ['zoom'], 4, 11, 8, 15],
          'text-allow-overlap': true, 'text-ignore-placement': true,
        },
        paint: { 'text-color': ['match', ['get', 'kind'], 'sea', '#3d6f94', '#7a2e2e'], 'text-halo-color': '#fff', 'text-halo-width': 1.5 } },
    ],
  };
}

function roads(): StyleSpecification['layers'] {
  const cls = (c: string[]): ExpressionSpecification => ['in', ['get', 'class'], ['literal', c]];
  const width = (z: number[], w: number[]): ExpressionSpecification =>
    ['interpolate', ['exponential', 1.5], ['zoom'], ...z.flatMap((zz, i) => [zz, w[i]!])] as ExpressionSpecification;
  return [
    { id: 'road-minor', type: 'line', source: 'basemap', 'source-layer': 'transportation', minzoom: 12,
      filter: cls(['minor', 'service', 'track', 'path']), layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#fff', 'line-width': width([12, 18], [0.5, 8]) } },
    { id: 'road-secondary', type: 'line', source: 'basemap', 'source-layer': 'transportation', minzoom: 8,
      filter: cls(['secondary', 'tertiary']), layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#fffbe6', 'line-width': width([8, 18], [0.5, 14]) } },
    { id: 'road-primary', type: 'line', source: 'basemap', 'source-layer': 'transportation', minzoom: 6,
      filter: cls(['primary', 'trunk']), layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#fcd68a', 'line-width': width([6, 18], [0.6, 18]) } },
    { id: 'road-motorway', type: 'line', source: 'basemap', 'source-layer': 'transportation', minzoom: 5,
      filter: cls(['motorway']), layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#f2a463', 'line-width': width([5, 18], [0.8, 20]) } },
    { id: 'rail', type: 'line', source: 'basemap', 'source-layer': 'transportation', minzoom: 10,
      filter: cls(['rail']), paint: { 'line-color': '#b5b0a8', 'line-width': 1.2, 'line-dasharray': [3, 3] } },
  ];
}
