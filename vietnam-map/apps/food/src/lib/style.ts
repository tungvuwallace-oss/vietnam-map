import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import labels from '../../../../pipeline/boundaries/sovereignty-labels.geojson?raw';
import type { Pack } from './packs';

const C = { land: '#0c0a1a', water: '#0b2340', park: '#0f2623', casing: '#07060f', road: '#2b2752', major: '#4b3a94', motorway: '#a3278f', text: '#b7b2e3', halo: '#07060f' };
const REG = ['Noto Sans Regular'], MED = ['Noto Sans Medium'];
const BIG = ['motorway', 'trunk'], MID = ['primary', 'secondary'];

const width = (k: number): any => ['interpolate', ['exponential', 1.5], ['zoom'],
  6, ['match', ['get', 'c'], BIG, 1 * k, 0.4 * k],
  12, ['match', ['get', 'c'], BIG, 4 * k, MID, 3 * k, ['tertiary'], 2 * k, 0.7 * k],
  16, ['match', ['get', 'c'], BIG, 14 * k, MID, 12 * k, ['tertiary'], 10 * k, ['footway', 'path', 'steps', 'cycleway', 'track'], 1.5 * k, 6 * k],
  19, ['match', ['get', 'c'], BIG, 44 * k, MID, 40 * k, ['tertiary'], 32 * k, ['footway', 'path', 'steps', 'cycleway', 'track'], 5 * k, 22 * k]];

function group(p: Pack): { base: LayerSpecification[]; text: LayerSpecification[] } {
  const s = p.id, L = (id: string, l: any): LayerSpecification => ({ id: `${s}-${id}`, source: s, ...l }), min = p.national ? 0 : 10;
  const line = { 'line-cap': 'round', 'line-join': 'round' };
  const solid = ['!=', ['get', 'c'], 'ferry'];
  return {
    base: [
      ...(p.national ? [] : [{ id: `${s}-land`, type: 'fill', source: `${s}-box`, minzoom: 10, paint: { 'fill-color': C.land } } as LayerSpecification]),
      L('park', { type: 'fill', 'source-layer': 'landuse', minzoom: min, filter: ['in', ['get', 'c'], ['literal', ['park', 'recreation', 'golf', 'protected', 'cemetery']]], paint: { 'fill-color': C.park, 'fill-opacity': p.national ? 0.6 : 1 } }),
      L('water', { type: 'fill', 'source-layer': 'water', minzoom: min, filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': C.water } }),
      L('stream', { type: 'line', 'source-layer': 'water', minzoom: Math.max(min, 9), filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': C.water, 'line-width': 1.2 } }),
      ...(p.national ? [L('admin', { type: 'line', 'source-layer': 'admin', filter: ['==', ['get', 'c'], 'region'], paint: { 'line-color': '#5d5599', 'line-width': 0.8, 'line-dasharray': [3, 2] } })] : []),
      L('ferry', { type: 'line', 'source-layer': 'roads', minzoom: min, filter: ['==', ['get', 'c'], 'ferry'], paint: { 'line-color': '#2b7fa8', 'line-width': 1.2, 'line-dasharray': [3, 3] } }),
      L('casing', { type: 'line', 'source-layer': 'roads', minzoom: Math.max(min, 9), filter: solid, layout: line, paint: { 'line-color': C.casing, 'line-width': width(1.25) } }),
      L('road', { type: 'line', 'source-layer': 'roads', minzoom: min, filter: solid, layout: line,
        paint: { 'line-color': ['match', ['get', 'c'], ['motorway'], C.motorway, ['trunk', 'primary'], C.major, C.road], 'line-width': width(1) } }),
    ],
    text: [
      L('roadname', { type: 'symbol', 'source-layer': 'roads', minzoom: Math.max(min, 11), filter: ['has', 'name'],
        layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': REG, 'text-size': 11.5, 'symbol-spacing': 350 },
        paint: { 'text-color': C.text, 'text-halo-color': C.halo, 'text-halo-width': 1.5 } }),
      L('place', { type: 'symbol', 'source-layer': 'labels', minzoom: p.national ? 5 : 12, ...(p.national ? { maxzoom: 12 } : {}),
        filter: ['all', ['has', 'name'], ['!=', ['get', 'c'], 'region'], ['!', ['in', 'Khu phố ', ['get', 'name']]]],
        layout: { 'text-field': ['get', 'name'], 'text-font': MED, 'text-size': ['match', ['coalesce', ['get', 'cls'], ''], 'city', 15, 'town', 13, 12], 'text-max-width': 8,
          'symbol-sort-key': ['match', ['coalesce', ['get', 'cls'], ''], 'city', 0, 'town', 1, 2] },
        paint: { 'text-color': C.text, 'text-halo-color': C.halo, 'text-halo-width': 1.6 } }),
    ],
  };
}

export function buildStyle(packs: Pack[]): StyleSpecification {
  const groups = [...packs].sort((a, b) => +!!b.national - +!!a.national).map(group);
  const sources: StyleSpecification['sources'] = {};
  for (const p of packs) {
    sources[p.id] = { type: 'vector', url: `pmtiles://${p.id}.pmtiles`, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, <a href="https://overturemaps.org">Overture Maps</a>' };
    const [w, s, e, n] = p.bbox;
    if (!p.national) sources[`${p.id}-box`] = { type: 'geojson', data: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] } };
  }
  sources['sea'] = { type: 'geojson', data: new URL('packs/sea.geojson', document.baseURI).href, tolerance: 0.6 };
  sources['sovereignty'] = { type: 'geojson', data: JSON.parse(labels) };
  return {
    version: 8,
    glyphs: new URL('fonts/{fontstack}/{range}.pbf', document.baseURI).href.replace(/%7B/g, '{').replace(/%7D/g, '}'),
    sources,
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': C.land } },
      { id: 'sea', type: 'fill', source: 'sea', paint: { 'fill-color': C.water } },
      ...groups.flatMap((g) => g.base),
      ...groups.flatMap((g) => g.text),
      { id: 'sovereignty', type: 'symbol', source: 'sovereignty',
        layout: { 'text-field': ['case', ['==', ['get', 'sublabel'], ''], ['get', 'label'], ['concat', ['get', 'label'], '\n', ['get', 'sublabel']]], 'text-font': MED, 'text-size': 13, 'text-allow-overlap': true },
        paint: { 'text-color': '#7fdcf5', 'text-halo-color': '#0b2340', 'text-halo-width': 1.5 } },
    ],
  };
}
