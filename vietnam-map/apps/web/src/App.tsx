import { useCallback, useEffect, useRef, useState } from 'react';
import maplibregl, { type Map as MlMap, type GeoJSONSource } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import type { TravelMode } from '@vnmap/core';
import { buildStyle } from './map/style';
import { api, type Place, type PlaceHit, type Route } from './api';
import { SearchBox } from './components/SearchBox';
import { PlacePanel } from './components/PlacePanel';
import { RoutePanel } from './components/RoutePanel';
import { ReportDialog } from './components/ReportDialog';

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
  const [userPos, setUserPos] = useState<{ lat: number; lng: number } | null>(null);
  const [routing, setRouting] = useState<{ from: Picked | null; to: Picked } | null>(null);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [report, setReport] = useState<Picked | null>(null);

  // Khởi tạo bản đồ
  useEffect(() => {
    if (!container.current || map.current) return;
    const m = new maplibregl.Map({
      container: container.current,
      style: buildStyle(),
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

    m.on('load', () => {
      m.addSource('route', { type: 'geojson', data: EMPTY });
      m.addLayer({ id: 'route-alt', type: 'line', source: 'route', filter: ['!=', ['get', 'main'], true],
        layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#9db4cc', 'line-width': 6 } });
      m.addLayer({ id: 'route-main', type: 'line', source: 'route', filter: ['==', ['get', 'main'], true],
        layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#1a73e8', 'line-width': 7 } });
    });

    // Bấm vào bản đồ → tra địa chỉ tại điểm đó
    m.on('click', async (e) => {
      const { lng, lat } = e.lngLat;
      setPicked({ lng, lat, label: 'Đang tra địa chỉ…' });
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
    const from: Picked | null = userPos ? { ...userPos, label: 'Vị trí của bạn' } : null;
    setRouting({ from, to });
  };

  const closeRoute = () => { setRouting(null); setRoutes([]); };

  return (
    <div className="app">
      <div ref={container} className="map" />
      <aside className="sidebar">
        <div className="brand">Vietnam Map</div>
        {routing ? (
          <RoutePanel
            from={routing.from}
            to={routing.to}
            onFromChange={(from) => setRouting({ ...routing, from })}
            near={userPos ?? undefined}
            routes={routes}
            onRoute={async (mode: TravelMode) => {
              if (!routing.from) return;
              const res = await api.route([routing.from.lng, routing.from.lat], [routing.to.lng, routing.to.lat], mode);
              setRoutes(res.routes);
            }}
            onClose={closeRoute}
          />
        ) : (
          <>
            <SearchBox near={userPos ?? undefined} onSelect={selectHit} />
            {picked && (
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
    </div>
  );
}
