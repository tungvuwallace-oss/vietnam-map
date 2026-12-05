import { useCallback, useEffect, useRef, useState } from 'react';
import maplibregl, { type Map as MlMap, type GeoJSONSource } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import type { TravelMode } from '@vnmap/core';
import { buildStyle, BASEMAP_LABEL_LAYERS, lineName, pointName } from './map/style';
import { api, type Place, type PlaceHit, type Route } from './api';
import { SearchBox } from './components/SearchBox';
import { PlacePanel } from './components/PlacePanel';
import { RoutePanel } from './components/RoutePanel';
import { ReportDialog } from './components/ReportDialog';
import { LayerPanel } from './components/LayerPanel';
import { EconPanel } from './components/EconPanel';
import type { EconFeatureKind } from './econApi';
import { useI18n, translate } from './i18n';
import { LangBar, TopNav } from './components/LangBar';
import { InquiryDialog, type InquiryTarget } from './components/InquiryDialog';
import {
  addEconLayers, loadEconLayer, setEconVisibility, setOcopSectorFilter, refreshBoundaries, zoomToCluster,
  POINT_LAYERS, CLUSTER_LAYERS, LAYER_INFO, type EconLayerKey,
} from './map/econLayers';

const protocol = new Protocol();
maplibregl.addProtocol('pmtiles', protocol.tile);

const VIETNAM_CENTER: [number, number] = [106.0, 16.0];
const EMPTY = { type: 'FeatureCollection' as const, features: [] };

export interface Picked {
  lng: number;
  lat: number;
  label: string;
  place?: Place;
}

export function App() {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const marker = useRef<maplibregl.Marker | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [userPos, setUserPos] = useState<{ lat: number; lng: number } | null>(null);
  const [routing, setRouting] = useState<{ from: Picked | null; to: Picked } | null>(null);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [report, setReport] = useState<Picked | null>(null);
  const [layers, setLayers] = useState<Record<EconLayerKey, boolean>>({ ocop: true, parks: true, clusters: true });
  const [sector, setSector] = useState<string | null>(null);
  const [counts, setCounts] = useState<Partial<Record<EconLayerKey, number>>>({});
  const [layerError, setLayerError] = useState<string | null>(null);
  // "?ocop=<id>" mở sẵn thẻ chủ thể OCOP (vd liên kết "Xem trang công khai" từ cổng doanh nghiệp).
  const [econ, setEcon] = useState<{ kind: EconFeatureKind; id: string } | null>(() => {
    const id = new URLSearchParams(window.location.search).get('ocop');
    return id ? { kind: 'ocop', id } : null;
  });
  const [inquiry, setInquiry] = useState<InquiryTarget | null>(null);
  const { t, lang } = useI18n();
  const langRef = useRef(lang);
  langRef.current = lang;
  const layersRef = useRef(layers);
  layersRef.current = layers;

  // Nhãn bản đồ nền theo ngôn ngữ giao diện
  useEffect(() => {
    const m = map.current;
    if (!m || !mapReady) return;
    for (const [id, kind] of BASEMAP_LABEL_LAYERS) {
      if (m.getLayer(id)) m.setLayoutProperty(id, 'text-field', kind === 'line' ? lineName(lang) : pointName(lang));
    }
  }, [lang, mapReady]);

  // Khởi tạo bản đồ
  useEffect(() => {
    if (!container.current || map.current) return;
    const m = new maplibregl.Map({
      container: container.current,
      style: buildStyle(langRef.current),
      center: VIETNAM_CENTER,
      zoom: 5,
      maxBounds: [[95, 2], [125, 27]],
      hash: true,
      attributionControl: { compact: true },
    });
    m.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), 'bottom-right');
    const geo = new maplibregl.GeolocateControl({ trackUserLocation: true, positionOptions: { enableHighAccuracy: true } });
    geo.on('geolocate', (e: any) => setUserPos({ lat: e.coords.latitude, lng: e.coords.longitude }));
    m.addControl(geo, 'bottom-right');
    m.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');

    // 'style.load' thay vì 'load': 'load' không bao giờ bắn nếu tile nền lỗi (vd tile server chưa chạy),
    // còn lớp phủ (tuyến đường, OCOP/KCN/CCN) vẫn phải dùng được.
    m.on('style.load', () => {
      if (m.getSource('route')) return;
      addEconLayers(m);
      m.addSource('route', { type: 'geojson', data: EMPTY });
      m.addLayer({ id: 'route-alt', type: 'line', source: 'route', filter: ['!=', ['get', 'main'], true],
        layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#9db4cc', 'line-width': 6 } });
      m.addLayer({ id: 'route-main', type: 'line', source: 'route', filter: ['==', ['get', 'main'], true],
        layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#1a73e8', 'line-width': 7 } });
      setMapReady(true);
    });

    // Lớp kinh tế: bấm cụm → phóng to, bấm điểm/ranh giới → mở thẻ chi tiết
    const econHit = (point: maplibregl.PointLike) => {
      const ids = [...CLUSTER_LAYERS, ...POINT_LAYERS, 'econ-boundary-fill'].filter((id) => m.getLayer(id));
      return m.queryRenderedFeatures(point, { layers: ids })[0];
    };
    m.on('mousemove', (e) => { m.getCanvas().style.cursor = econHit(e.point) ? 'pointer' : ''; });
    m.on('moveend', () => refreshBoundaries(m, layersRef.current));

    // Bấm vào bản đồ → tra địa chỉ tại điểm đó
    m.on('click', async (e) => {
      const hit = econHit(e.point);
      if (hit) {
        const layerId = hit.layer.id;
        if (layerId.endsWith('-cluster')) { zoomToCluster(m, layerId, hit); return; }
        const p = hit.properties as Record<string, any>;
        const isOcop = layerId === 'econ-ocop-point';
        setPicked(null);
        setEcon({ kind: isOcop ? 'ocop' : 'industrial', id: String(layerId === 'econ-boundary-fill' ? p.asset_id : p.id) });
        return;
      }
      setEcon(null);
      const { lng, lat } = e.lngLat;
      setPicked({ lng, lat, label: translate(langRef.current, 'place.lookup') });
      try {
        const r = await api.reverse(lat, lng);
        if (r.place) {
          const place = await api.place(r.place.id);
          setPicked({ lng: place.lng, lat: place.lat, label: place.name, place });
          return;
        }
        const addr = r.address ? [r.address.housenumber, r.address.street].filter(Boolean).join(' ') : '';
        const admin = (r.admin ?? []).map((a) => a.name).join(', ');
        setPicked({ lng, lat, label: [addr, admin].filter(Boolean).join(', ') || `${lat.toFixed(5)}, ${lng.toFixed(5)}` });
      } catch {
        setPicked({ lng, lat, label: `${lat.toFixed(5)}, ${lng.toFixed(5)}` });
      }
    });

    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, []);

  // Bật/tắt và tải lớp kinh tế
  useEffect(() => {
    const m = map.current;
    if (!m || !mapReady) return;
    (Object.keys(layers) as EconLayerKey[]).forEach((k) => {
      setEconVisibility(m, k, layers[k]);
      if (layers[k]) {
        loadEconLayer(m, k)
          .then((n) => { if (n >= 0) setCounts((c) => ({ ...c, [k]: n })); })
          .catch(() => setLayerError(t('layers.error', { name: t(`layers.${k}`) })));
      }
    });
    refreshBoundaries(m, layers);
  }, [layers, mapReady]);

  // Lọc OCOP theo ngành
  useEffect(() => {
    const m = map.current;
    if (!m || !mapReady) return;
    const n = setOcopSectorFilter(m, sector);
    if (n >= 0) setCounts((c) => ({ ...c, ocop: n }));
  }, [sector, mapReady]);

  // Đổi ngôn ngữ → tải lại tên KCN/CCN theo ngôn ngữ mới
  useEffect(() => {
    const m = map.current;
    if (!m || !mapReady) return;
    (['parks', 'clusters'] as EconLayerKey[]).forEach((k) => { if (layersRef.current[k]) loadEconLayer(m, k, true).catch(() => {}); });
  }, [lang]); // eslint-disable-line react-hooks/exhaustive-deps

  // Marker cho điểm đang chọn
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    marker.current?.remove();
    if (picked) marker.current = new maplibregl.Marker({ color: '#d93025' }).setLngLat([picked.lng, picked.lat]).addTo(m);
  }, [picked]);

  // Vẽ tuyến đường
  useEffect(() => {
    const src = map.current?.getSource('route') as GeoJSONSource | undefined;
    if (!src) return;
    src.setData({
      type: 'FeatureCollection',
      features: routes.map((r, i) => ({ type: 'Feature', properties: { main: i === 0 }, geometry: r.geometry })),
    });
    if (routes[0]) {
      const b = new maplibregl.LngLatBounds();
      routes[0].geometry.coordinates.forEach((c) => b.extend(c));
      const wide = window.innerWidth > 640;
      map.current!.fitBounds(b, { padding: { top: 80, bottom: wide ? 80 : 320, left: wide ? 420 : 40, right: 60 }, maxZoom: 16 });
    }
  }, [routes]);

  const selectHit = useCallback(async (hit: PlaceHit) => {
    const { lat, lon } = hit.location;
    map.current?.flyTo({ center: [lon, lat], zoom: 16 });
    setPicked({ lng: lon, lat, label: hit.name });
    try {
      const place = await api.place(hit.id);
      setPicked({ lng: place.lng, lat: place.lat, label: place.name, place });
    } catch { /* giữ thông tin từ kết quả tìm kiếm */ }
  }, []);

  const startRoute = (to: Picked) => {
    const from: Picked | null = userPos ? { ...userPos, label: t('place.you') } : null;
    setRouting({ from, to });
  };

  const closeRoute = () => { setRouting(null); setRoutes([]); };

  return (
    <div className="app">
      <div ref={container} className="map" />
      <aside className="sidebar">
        <div className="brand-row"><div className="brand">{t('brand')}</div><LangBar /></div>
        <TopNav current="map" />
        {routing ? (
          <RoutePanel
            from={routing.from}
            to={routing.to}
            onFromChange={(from) => setRouting({ ...routing, from })}
            near={userPos ?? undefined}
            routes={routes}
            onRoute={async (mode: TravelMode) => {
              if (!routing.from) return;
              const res = await api.route([routing.from.lng, routing.from.lat], [routing.to.lng, routing.to.lat], mode, lang);
              setRoutes(res.routes);
            }}
            onClose={closeRoute}
          />
        ) : (
          <>
            <SearchBox
              near={userPos ?? undefined}
              onSelect={(h) => { setEcon(null); selectHit(h); }}
              onSelectEcon={(h) => {
                setPicked(null);
                let kind: EconFeatureKind = h.type === 'industrial_park' || h.type === 'industrial_cluster' ? 'industrial' : 'ocop';
                let id = h.id;
                if (h.type === 'ocop_product') { if (!h.entity_id) return; id = h.entity_id; kind = 'ocop'; } // sản phẩm → mở chủ thể
                setEcon({ kind, id });
                if (h.has_point && h.lat != null && h.lng != null) map.current?.flyTo({ center: [h.lng, h.lat], zoom: 14 });
              }}
            />
            {econ && (
              <EconPanel
                kind={econ.kind}
                id={econ.id}
                onOpen={(kind, id) => setEcon({ kind, id })}
                onClose={() => setEcon(null)}
                onDirections={(lng, lat, label) => startRoute({ lng, lat, label })}
                onInquire={setInquiry}
              />
            )}
            {!econ && !picked && (
              <LayerPanel active={layers} counts={counts} error={layerError} onToggle={(k) => setLayers((l) => ({ ...l, [k]: !l[k] }))} sector={sector} onSector={setSector} />
            )}
            {!econ && picked && (
              <PlacePanel
                picked={picked}
                onDirections={() => startRoute(picked)}
                onReport={() => setReport(picked)}
                onClose={() => setPicked(null)}
              />
            )}
          </>
        )}
      </aside>
      {report && <ReportDialog at={report} onClose={() => setReport(null)} />}
      {inquiry && <InquiryDialog target={inquiry} onClose={() => setInquiry(null)} />}
    </div>
  );
}
