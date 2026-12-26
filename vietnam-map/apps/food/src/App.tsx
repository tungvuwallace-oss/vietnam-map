import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import maplibregl, { type GeoJSONSource, type Map as MlMap } from 'maplibre-gl';
import { PMTiles, Protocol } from 'pmtiles';
import type { TravelMode } from '@vnmap/core';
import { buildStyle } from './lib/style';
import { inPack, loadIndex, PackSource, packState, type Pack, type PackState } from './lib/packs';
import { fold, GROUPS, loadFood, searchFood, type Food, type Group, type Pick, type Unplaced } from './lib/food';
import { distM, type LL, type Route } from './lib/graph';
import { findRoute } from './lib/routing';
import { store, type Saved } from './lib/store';
import { summaries, sync, type Summary } from './lib/reviews';
import { dishOf } from './lib/dish';
import { AddForm, FoodRow, PacksPanel, PickCard, RouteCard } from './components';
import { PlaceCard } from './PlaceCard';
import { InstallHint } from './InstallHint';
import { useNavigation } from './useNavigation';

export interface Spot { id: string; name: string; address: string; lng: number; lat: number; group?: Group; dish?: string; pick?: Pick }
type View = 'home' | 'packs' | 'add';
const GLOW: any = ['match', ['get', 'g'], 'cafe', '#ffb43c', 'chay', '#3dffa0', 'haisan', '#3ca0ff', 'bar', '#f7ff3c', 'banh', '#ff9ae8', 'quocte', '#b07bff', '#ff2bd6'];
const EMPTY = { type: 'FeatureCollection' as const, features: [] };

const browsePadding = () => ({ top: 40, bottom: innerHeight * 0.5, left: 0, right: 0 });

export function App() {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const geo = useRef<maplibregl.GeolocateControl | null>(null);
  const follow = useRef(true);
  const sources = useRef(new Map<string, PackSource>());
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [states, setStates] = useState<Record<string, PackState>>({});
  const [online, setOnline] = useState(navigator.onLine);
  const [center, setCenter] = useState({ lng: 106.698, lat: 10.774, zoom: 13 });
  const [foods, setFoods] = useState<Record<string, Food[]>>({});
  const [picks, setPicks] = useState<Pick[]>([]);
  const [channel, setChannel] = useState({ name: '', url: '' });
  const [unplaced, setUnplaced] = useState<Unplaced[]>([]);
  const [pinning, setPinning] = useState<Unplaced | null>(null);
  const [sums, setSums] = useState<Record<string, Summary>>({});
  const [mine, setMine] = useState(store.mine);
  const [favs, setFavs] = useState(store.favs);
  const [group, setGroup] = useState<Group | 'video' | 'fav' | null>(null);
  const [q, setQ] = useState('');
  const [view, setView] = useState<View>('home');
  const [spot, setSpot] = useState<Spot | null>(null);
  const [me, setMe] = useState<LL | null>(null);
  const [trip, setTrip] = useState<{ from: Spot | null; to: Spot; mode: TravelMode } | null>(null);
  const [route, setRoute] = useState<Route | null>(null);
  const [geoMsg, setGeoMsg] = useState<string | null>(null);
  const [routeMsg, setRouteMsg] = useState<string | null>(null);

  const allPicks = useMemo(() => [...picks, ...mine], [picks, mine]);
  const pickIds = useMemo(() => new Set(allPicks.flatMap((p) => [p.id, p.matchId ?? p.id])), [allPicks]);
  const live = useRef({ trip, view, foods, allPicks });
  live.current = { trip, view, foods, allPicks };

  const refresh = useCallback(async (list: Pack[]) => {
    setStates(Object.fromEntries(await Promise.all(list.map(async (p) => [p.id, await packState(p)]))));
    sources.current.forEach((s) => s.reset());
  }, []);

  const reload = useCallback(() => { summaries().then(setSums); }, []);
  useEffect(() => { if (online) sync().then(reload); else reload(); }, [online, reload]);

  // Khởi tạo
  useEffect(() => {
    let dead = false;
    (async () => {
      const idx = await loadIndex();
      if (dead || !box.current) return;
      const proto = new Protocol();
      for (const p of idx.packs) {
        const s = new PackSource(`${p.id}.pmtiles`);
        sources.current.set(p.id, s); proto.add(new PMTiles(s));
      }
      maplibregl.addProtocol('pmtiles', proto.tile);
      setPacks(idx.packs); refresh(idx.packs);
      fetch(new URL('picks.json', document.baseURI)).then((r) => r.json()).then((d) => { setPicks(d.items); setUnplaced(d.unplaced ?? []); setChannel(d.channel); }).catch(() => {});

      const m = new maplibregl.Map({
        container: box.current, style: buildStyle(idx.packs), center: [106.698, 10.774], zoom: 13, minZoom: 4,
        maxBounds: [[95, 2], [125, 27]], hash: true, attributionControl: { compact: true }, pitchWithRotate: false,
      });
      map.current = m;
      // Điện thoại: bảng thông tin che nửa dưới, nên tâm bản đồ nằm ở nửa trên
      if (innerWidth <= 720) m.setPadding(browsePadding());
      const g = (geo.current = new maplibregl.GeolocateControl({ trackUserLocation: true, positionOptions: { enableHighAccuracy: true }, fitBoundsOptions: { maxZoom: 16.5 } }));
      g.on('geolocate', (e: any) => { setMe([e.coords.longitude, e.coords.latitude]); setGeoMsg(null); });
      g.on('error', () => setGeoMsg('Chưa lấy được vị trí. Hãy cho phép trình duyệt dùng vị trí, hoặc chạm vào bản đồ để chọn điểm xuất phát.'));
      g.on('trackuserlocationstart', () => { follow.current = true; });
      m.on('dragstart', () => { follow.current = false; });
      m.addControl(g, 'top-right');
      m.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
      const moved = () => { const c = m.getCenter(); setCenter({ lng: c.lng, lat: c.lat, zoom: m.getZoom() }); };
      m.on('moveend', moved); moved();

      m.once('style.load', () => { // không đợi tải xong ô bản đồ
        m.addSource('route', { type: 'geojson', data: EMPTY });
        m.addLayer({ id: 'route-case', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ff2bd6', 'line-width': 12, 'line-blur': 6 } });
        m.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#19f0ff', 'line-width': 5 } });
        m.addSource('food', { type: 'geojson', data: EMPTY, cluster: true, clusterRadius: 46, clusterMaxZoom: 14 });
        m.addLayer({ id: 'cluster', type: 'circle', source: 'food', minzoom: 11, filter: ['has', 'point_count'],
          paint: { 'circle-color': '#160f33', 'circle-stroke-color': '#19f0ff', 'circle-stroke-width': 1.5, 'circle-radius': ['step', ['get', 'point_count'], 12, 20, 15, 200, 19] } });
        m.addLayer({ id: 'cluster-n', type: 'symbol', source: 'food', minzoom: 11, filter: ['has', 'point_count'],
          layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Medium'], 'text-size': 11.5, 'text-allow-overlap': true }, paint: { 'text-color': '#c9fbff' } });
        const one: any = ['!', ['has', 'point_count']];
        m.addLayer({ id: 'food-glow', type: 'circle', source: 'food', minzoom: 11, filter: one,
          paint: { 'circle-color': GLOW, 'circle-blur': 1, 'circle-opacity': 0.55, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 8, 17, 18] } });
        m.addLayer({ id: 'food', type: 'circle', source: 'food', minzoom: 11, filter: one,
          paint: { 'circle-color': GLOW, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 3, 17, 5.5], 'circle-stroke-color': '#0c0a1a', 'circle-stroke-width': 1.5 } });
        // Tên quán, dòng dưới là món đặc trưng và điểm (nếu đã có người đánh giá)
        m.addLayer({ id: 'food-name', type: 'symbol', source: 'food', minzoom: 14.5, filter: one,
          layout: {
            'text-field': ['format', ['get', 'name'], {}, ['case', ['==', ['get', 'sub'], ''], '', ['concat', '\n', ['get', 'sub']]], { 'font-scale': 0.95, 'text-color': '#f7ff3c' }],
            'text-font': ['Noto Sans Medium'], 'text-size': 12.5, 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': 0.8, 'text-justify': 'auto', 'text-max-width': 11,
            'symbol-sort-key': ['get', 'rank'],
          },
          paint: { 'text-color': '#f3f0ff', 'text-halo-color': '#07060f', 'text-halo-width': 1.8 } });
        setReady(true);
        // Đã từng cho phép vị trí thì bật luôn, không bắt bấm lại
        navigator.permissions?.query({ name: 'geolocation' }).then((x) => { if (x.state === 'granted') g.trigger(); }).catch(() => {});
      });
      m.on('click', async (e) => {
        const f = m.queryRenderedFeatures([[e.point.x - 8, e.point.y - 8], [e.point.x + 8, e.point.y + 8]], { layers: ['food', 'cluster'].filter((l) => m.getLayer(l)) })[0];
        if (f?.layer.id === 'cluster') {
          const z = await (m.getSource('food') as GeoJSONSource).getClusterExpansionZoom(f.properties.cluster_id);
          m.easeTo({ center: (f.geometry as any).coordinates, zoom: z + 0.3 });
          return;
        }
        const x = f && live.current.foods[f.properties.p]?.[f.properties.i];
        const at: Spot = x ?? { id: `diem-${Date.now()}`, name: 'Điểm đã chọn', address: '', lng: e.lngLat.lng, lat: e.lngLat.lat };
        const { trip: t, view: v } = live.current;
        if (t && !t.from) { setTrip({ ...t, from: at }); return; }
        if (t) return;
        if (v !== 'add') setView('home');
        setSpot(at);
      });
    })().catch((e) => setError(navigator.onLine ? e.message : 'Lần đầu mở ứng dụng cần có mạng để tải dữ liệu.'));
    const net = () => setOnline(navigator.onLine);
    addEventListener('online', net); addEventListener('offline', net);
    return () => { dead = true; map.current?.remove(); map.current = null; removeEventListener('online', net); removeEventListener('offline', net); };
  }, [refresh]);

  // Nạp quán của khu vực đang xem; khi tìm kiếm thì nạp thêm các khu vực đã lưu
  const asked = useRef(new Set<string>());
  useEffect(() => {
    for (const p of packs) {
      const seen = center.zoom >= 10 && inPack(p, center.lng, center.lat), wanted = q.trim().length > 1 && states[p.id] === 'saved';
      if (p.national || asked.current.has(p.id) || !(seen || wanted)) continue;
      asked.current.add(p.id);
      loadFood(p.id).then((l) => setFoods((f) => ({ ...f, [p.id]: l }))).catch(() => asked.current.delete(p.id));
    }
  }, [packs, center, q, states, online]);

  useEffect(() => {
    if (!ready) return;
    // Quán có đánh giá, rồi quán rõ món, được ưu tiên hiện tên khi bản đồ chật
    const tag = (x: Food) => { const s = sums[x.id], d = x.dish || s?.dish; return { sub: [d, s && `${String(s.avg).replace('.', ',')}/5`].filter(Boolean).join(' · '), rank: s ? 0 : d ? 1 : 2 }; };
    const features = group === 'video' || group === 'fav' ? [] : Object.entries(foods).flatMap(([p, l]) => l.flatMap((x, i) => ((group && x.group !== group) || pickIds.has(x.id) ? [] : [{
      type: 'Feature' as const, properties: { p, i, g: x.group, name: x.name, ...tag(x) }, geometry: { type: 'Point' as const, coordinates: [x.lng, x.lat] },
    }])));
    (map.current!.getSource('food') as GeoJSONSource).setData({ type: 'FeatureCollection', features });
  }, [foods, group, ready, sums, pickIds]);

  const open = useCallback((s: Spot) => {
    setSpot(s); setView('home'); setQ('');
    map.current?.easeTo({ center: [s.lng, s.lat], zoom: Math.max(map.current.getZoom(), 16) });
  }, []);

  // Ghim quán trong video và quán yêu thích
  useEffect(() => {
    if (!ready) return;
    const ms: maplibregl.Marker[] = [];
    const pin = (s: Spot, cls: string, img?: string) => {
      const el = document.createElement('button');
      el.className = `pin ${cls}`; el.setAttribute('aria-label', s.name);
      if (img) { const i = new Image(); i.src = img; i.alt = ''; i.onerror = () => i.remove(); el.append(i); }
      el.onclick = (e) => { e.stopPropagation(); open(s); };
      const t = document.createElement('span'), d = document.createElement('b');
      t.textContent = s.name; d.textContent = dishOf(s.name); t.append(d); el.append(t);
      ms.push(new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([s.lng, s.lat]).addTo(map.current!));
    };
    if (group === null || group === 'video') allPicks.forEach((p) => pin({ ...p, pick: p }, 'video', p.videos?.[0] && thumb(p.videos[0].videoId)));
    if (group === 'fav') favs.forEach((f) => pin(f, 'fav'));
    return () => ms.forEach((m) => m.remove());
  }, [allPicks, favs, group, ready, open]);

  const routing = !!trip;
  useEffect(() => { // đang chỉ đường thì ẩn các quán khác cho dễ nhìn
    if (ready) for (const l of ['cluster', 'cluster-n', 'food-glow', 'food', 'food-name']) map.current!.setLayoutProperty(l, 'visibility', routing ? 'none' : 'visible');
  }, [routing, ready]);

  useEffect(() => { // ghim điểm đang chọn
    if (!ready || !spot || spot.pick) return;
    const m = new maplibregl.Marker({ color: '#ff2bd6' }).setLngLat([spot.lng, spot.lat]).addTo(map.current!);
    return () => { m.remove(); };
  }, [spot, ready]);

  // Chỉ đường
  const from: LL | null = trip?.from ? [trip.from.lng, trip.from.lat] : null;
  useEffect(() => {
    setRoute(null);
    if (!trip || !from) return;
    let stale = false;
    setRouteMsg('Đang tìm đường…');
    findRoute(packs, from, [trip.to.lng, trip.to.lat], trip.mode)
      .then((r) => { if (!stale) { setRoute(r); setRouteMsg(null); } })
      .catch((e) => { if (!stale) setRouteMsg(e.message); });
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from?.[0], from?.[1], trip?.to.id, trip?.mode, packs]);

  const nav = useNavigation(route, me, () => { if (me) setTrip((t) => t && { ...t, from: { ...HERE, lng: me[0], lat: me[1] } }); });

  useEffect(() => {
    if (!ready) return;
    (map.current!.getSource('route') as GeoJSONSource).setData(route ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: route.geometry } } : EMPTY);
    if (route && !nav.on) {
      const b = new maplibregl.LngLatBounds(); route.geometry.forEach((c) => b.extend(c));
      const wide = innerWidth > 720;
      map.current!.fitBounds(b, { padding: wide ? { top: 60, bottom: 60, left: 440, right: 70 } : { top: 20, bottom: 30, left: 40, right: 60 }, maxZoom: 16 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, ready]);

  // Đang dẫn đường: bản đồ chạy theo người đi, trừ khi họ tự kéo bản đồ (bấm nút định vị để bám lại)
  useEffect(() => { if (ready && innerWidth <= 720) map.current!.setPadding(nav.on ? { top: 110, bottom: 130, left: 0, right: 0 } : browsePadding()); }, [nav.on, ready]);
  useEffect(() => { if (nav.on && me && follow.current) map.current?.easeTo({ center: me, zoom: Math.max(map.current.getZoom(), 16.5), duration: 600 }); }, [nav.on, me]);

  const HERE: Spot = { id: 'toi', name: 'Vị trí của bạn', address: '', lng: 0, lat: 0 };
  const askLocation = () => { if (!me) geo.current?.trigger(); };
  const goTo = (to: Spot) => {
    askLocation();
    setTrip({ from: me ? { ...HERE, lng: me[0], lat: me[1] } : null, to, mode: trip?.mode ?? 'motorbike' });
    setRouteMsg(null); setView('home');
  };
  // Có vị trí sau khi đã bấm chỉ đường thì dùng luôn
  useEffect(() => { if (me) setTrip((t) => (t && !t.from ? { ...t, from: { ...HERE, lng: me[0], lat: me[1] } } : t)); }, [me]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeTrip = () => { nav.stop(); setTrip(null); setRoute(null); setRouteMsg(null); };

  const list = useMemo(() => Object.values(foods).flat(), [foods]);
  const near = me ? { lng: me[0], lat: me[1] } : center;
  const results: Spot[] = useMemo(() => {
    if (q.trim().length < 2) return [];
    const f = fold(q), vids = allPicks.filter((p) => fold(`${p.name} ${p.address}`).includes(f)).map((p) => ({ ...p, pick: p }));
    return [...vids, ...searchFood(group && group in GROUPS ? list.filter((x) => x.group === group) : list, q, center).filter((x) => !pickIds.has(x.id))];
  }, [q, list, allPicks, pickIds, group, center]);

  const around: Spot[] = useMemo(() => {
    if (!me) return [];
    const m = (x: { lng: number; lat: number }) => distM(me[0], me[1], x.lng, x.lat);
    return [...allPicks.filter((p) => m(p) < 2000).map((p) => ({ ...p, pick: p })), ...list.filter((x) => (!group || x.group === group) && !pickIds.has(x.id) && Math.abs(x.lat - me[1]) < 0.01 && m(x) < 1000)]
      .sort((a, b) => m(a) - m(b)).slice(0, 40);
  }, [me, list, allPicks, pickIds, group]);
  const todo = useMemo(() => unplaced.filter((u) => !mine.some((p) => p.name === u.name)), [unplaced, mine]);
  const byKm = useMemo(() => [...allPicks].sort((a, b) => distM(near.lng, near.lat, a.lng, a.lat) - distM(near.lng, near.lat, b.lng, b.lat)), [allPicks, near.lng, near.lat]);

  const toggleFav = (s: Spot) => {
    const { id, name, address, lng, lat } = s, next: Saved[] = favs.some((f) => f.id === id) ? favs.filter((f) => f.id !== id) : [{ id, name, address, lng, lat }, ...favs];
    setFavs(next); store.setFavs(next);
  };
  const here = packs.find((p) => !p.national && inPack(p, center.lng, center.lat));
  const km = (s: { lng: number; lat: number }) => distM(near.lng, near.lat, s.lng, s.lat) / 1000;

  if (error) return <main className="fatal"><h1>Không mở được bản đồ</h1><p>{error}</p><button className="primary" onClick={() => location.reload()}>Thử lại</button></main>;

  return (
    <div className={`app${nav.on ? ' navigating' : ''}${center.zoom < 14.5 ? ' far' : ''}${trip ? ' routing' : ''}`}>
      <div ref={box} className="map" />
      {nav.on && nav.now && (
        <div className="nav-banner" role="status"><strong>{nav.now.text}</strong><span>{nav.now.dist}</span></div>
      )}
      <aside className="panel">
        {!online && <div className="offline" role="status">Không có mạng. Bạn vẫn dùng được các khu vực đã tải.</div>}
        {trip ? (
          <RouteCard trip={trip} route={route} message={routeMsg} nav={nav} onMode={(mode) => setTrip({ ...trip, mode })} onLocate={() => geo.current?.trigger()}
            onSwapFrom={() => setTrip({ ...trip, from: null })} onClose={closeTrip}
            onStart={() => { follow.current = true; askLocation(); nav.start(); if (route && !me) map.current?.easeTo({ center: route.geometry[0], zoom: 16.5 }); }} />
        ) : view === 'packs' ? (
          <PacksPanel packs={packs} states={states} online={online} onChange={() => refresh(packs)} onClose={() => setView('home')}
            onShow={(p) => { map.current?.fitBounds([[p.bbox[0], p.bbox[1]], [p.bbox[2], p.bbox[3]]]); setView('home'); }} />
        ) : view === 'add' ? (
          <AddForm key={pinning?.name} at={spot} from={pinning} onClose={() => { setView('home'); setPinning(null); }} onSave={(p) => { setPinning(null); const n = [p, ...mine]; setMine(n); store.setMine(n); open({ ...p, pick: p }); }} />
        ) : (
          <>
            <div className="search">
              <input id="q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm quán, món, tên đường" aria-label="Tìm quán" autoComplete="off" />
              <button onClick={() => setView('packs')}>Tải offline</button>
            </div>
            <div className="chips" role="group" aria-label="Lọc quán">
              <Chip on={group === 'video'} onClick={() => setGroup(group === 'video' ? null : 'video')}>Reviewer</Chip>
              <Chip on={group === 'fav'} onClick={() => setGroup(group === 'fav' ? null : 'fav')}>Đã lưu</Chip>
              {(Object.keys(GROUPS) as Group[]).map((g) => <Chip key={g} on={group === g} onClick={() => setGroup(group === g ? null : g)}>{GROUPS[g]}</Chip>)}
            </div>
            {q.trim().length > 1 ? (
              <ul className="list">
                {results.map((r) => <FoodRow key={r.id} spot={r} km={km(r)} sum={sums[r.id]} onOpen={() => open(r)} />)}
                {!results.length && <li className="empty">{here ? `Không thấy quán nào khớp ở ${here.name}. Thử gõ ngắn hơn, có dấu hay không dấu đều được.` : 'Hãy đưa bản đồ tới một thành phố có dữ liệu rồi tìm lại. Xem danh sách ở "Tải offline".'}</li>}
              </ul>
            ) : spot ? (
              <PlaceCard key={spot.id} spot={spot} km={me ? km(spot) : null} me={me} fav={favs.some((f) => f.id === spot.id)} online={online} channel={channel.name} onFav={() => toggleFav(spot)} onGo={() => goTo(spot)}
                onReviewed={reload} onAdd={() => setView('add')} onClose={() => setSpot(null)}
                onRemove={spot.pick?.mine ? () => { const n = mine.filter((p) => p.id !== spot.id); setMine(n); store.setMine(n); setSpot(null); } : undefined} />
            ) : group === 'fav' ? (
              <ul className="list">
                {favs.map((f) => <FoodRow key={f.id} spot={f} km={km(f)} sum={sums[f.id]} onOpen={() => open(f)} />)}
                {!favs.length && <li className="empty">Chưa lưu quán nào. Mở một quán rồi bấm "Lưu quán".</li>}
              </ul>
            ) : (
              <>
                <InstallHint />
                {group !== 'video' && (
                  <section>
                    <header><h2>Quanh bạn</h2>{!me && <button className="primary" onClick={() => geo.current?.trigger()}>Bật định vị</button>}</header>
                    {geoMsg && <p className="note" role="alert">{geoMsg}</p>}
                    {!me ? !geoMsg && <p className="empty">Bật định vị để thấy tên quán và món đặc trưng ngay quanh chỗ bạn đứng.</p>
                      : around.length ? <ul className="list">{around.map((r) => <FoodRow key={r.id} spot={r} km={km(r)} sum={sums[r.id]} onOpen={() => open(r)} />)}</ul>
                      : <p className="empty">Chưa có dữ liệu quán trong vòng 1 km quanh bạn.</p>}
                  </section>
                )}
                <section className="videos">
                  <header><h2>Reviewer đã ghé</h2><button onClick={() => { setSpot(null); setPinning(null); setView('add'); }}>Thêm quán</button></header>
                  {channel.url && <p className="meta">Từ kênh <a href={channel.url} target="_blank" rel="noreferrer">{channel.name}</a></p>}
                  <div className="cards">{byKm.slice(0, group === 'video' ? undefined : 12).map((p) => <PickCard key={p.id} pick={p} km={km(p)} onOpen={() => open({ ...p, pick: p })} />)}</div>
                  {group === 'video' && todo.length > 0 && <>
                    <h3>Chưa có vị trí ({todo.length})</h3>
                    <ul className="list todo">{todo.map((u) => (
                      <li key={u.name + u.videoId}><a href={`https://www.youtube.com/watch?v=${u.videoId}&t=${u.startS ?? 0}s`} target="_blank" rel="noreferrer"><strong>{u.name}</strong><span>{u.videoTitle}</span></a>
                        <button onClick={() => { setSpot(null); setPinning(u); setView('add'); }}>Ghim</button></li>
                    ))}</ul>
                  </>}
                </section>
              </>
            )}
          </>
        )}
      </aside>
    </div>
  );
}

export const thumb = (id: string) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button className="chip" aria-pressed={on} onClick={onClick}>{children}</button>;
}
