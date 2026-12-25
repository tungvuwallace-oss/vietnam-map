import { useRef, useState } from 'react';
import { formatDistance, formatDuration, TRAVEL_MODES, type TravelMode } from '@vnmap/core';
import { thumb, type Spot } from './App';
import { GROUPS, parseYouTube, type Pick } from './lib/food';
import type { Route } from './lib/graph';
import { downloadPack, packBytes, removePack, type Pack, type PackState } from './lib/packs';
import type { Nav } from './useNavigation';

const mb = (n: number) => `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0).replace('.', ',')} MB`;
const Close = ({ onClick, label = 'Đóng' }: { onClick: () => void; label?: string }) => <button className="close" onClick={onClick}>{label}</button>;
const videoUrl = (p: Pick) => `https://www.youtube.com/watch?v=${p.videoId}${p.startS ? `&t=${p.startS}s` : ''}`;
/** Ảnh bìa video; mất mạng mà chưa lưu ảnh thì ẩn đi. */
const Thumb = ({ id }: { id: string }) => { const [bad, setBad] = useState(false); return bad ? null : <img src={thumb(id)} alt="" width={320} height={180} loading="lazy" onError={() => setBad(true)} />; };

export function FoodRow({ spot, km, onOpen }: { spot: Spot; km: number; onOpen: () => void }) {
  return <li><button onClick={onOpen}><strong>{spot.name}</strong><span>{[spot.pick && 'Trong video', spot.group && GROUPS[spot.group], spot.address].filter(Boolean).join(' · ')}</span><em>{formatDistance(km)}</em></button></li>;
}

export function PickCard({ pick, km, onOpen }: { pick: Pick; km: number; onOpen: () => void }) {
  return <button className="card" onClick={onOpen}>{pick.videoId && <Thumb id={pick.videoId} />}<strong>{pick.name}</strong><span>{formatDistance(km)}{pick.address && ` · ${pick.address}`}</span></button>;
}

export function PlaceCard(p: { spot: Spot; km: number | null; fav: boolean; online: boolean; onFav: () => void; onGo: () => void; onAdd: () => void; onClose: () => void; onRemove?: () => void }) {
  const { spot, km } = p, v = spot.pick, free = spot.id.startsWith('diem-');
  const ask = encodeURIComponent(free ? `${spot.lat},${spot.lng}` : `${spot.name} ${spot.address}`);
  return (
    <section className="place">
      <header><h2>{spot.name}</h2><Close onClick={p.onClose} /></header>
      <p className="meta">{[spot.group && GROUPS[spot.group], km !== null && formatDistance(km), spot.address || (free && `${spot.lat.toFixed(5)}, ${spot.lng.toFixed(5)}`)].filter(Boolean).join(' · ')}</p>
      {v?.videoId && <a className="video" href={videoUrl(v)} target="_blank" rel="noreferrer"><Thumb id={v.videoId} /><span>{v.videoTitle || 'Xem video trên YouTube'}</span></a>}
      {v?.note && <p>{v.note}</p>}
      <div className="actions">
        <button className="primary" onClick={p.onGo}>Chỉ đường</button>
        {!free && <button aria-pressed={p.fav} onClick={p.onFav}>{p.fav ? 'Đã lưu' : 'Lưu quán'}</button>}
        {!v && <button onClick={p.onAdd}>Gắn video</button>}
        {p.onRemove && <button onClick={p.onRemove}>Xoá</button>}
      </div>
      {p.online && <a className="more" href={`https://www.google.com/maps/search/?api=1&query=${ask}`} target="_blank" rel="noreferrer">Xem đánh giá trên Google Maps</a>}
    </section>
  );
}

const MODES: TravelMode[] = ['motorbike', 'car', 'bike', 'foot'];
export function RouteCard(p: { trip: { from: Spot | null; to: Spot; mode: TravelMode }; route: Route | null; message: string | null; nav: Nav; onMode: (m: TravelMode) => void; onLocate: () => void; onSwapFrom: () => void; onStart: () => void; onClose: () => void }) {
  const { trip, route: r, nav } = p, gap = r && Math.max(r.startGapM, r.endGapM);
  if (nav.on) return (
    <section className="route">
      <div className="sum"><strong>{nav.leftKm === null ? 'Đang chờ GPS' : `Còn ${formatDistance(nav.leftKm)}`}</strong><span>tới {trip.to.name}</span></div>
      {p.message && <p className="note">{p.message}</p>}
      <div className="actions"><button className="primary" onClick={nav.stop}>Dừng dẫn đường</button><button aria-pressed={nav.muted} onClick={nav.toggleMute}>{nav.muted ? 'Bật tiếng' : 'Tắt tiếng'}</button></div>
    </section>
  );
  return (
    <section className="route">
      <header><h2>Chỉ đường</h2><Close onClick={p.onClose} /></header>
      <dl>
        <dt>Từ</dt><dd>{trip.from ? <>{trip.from.name} <button className="link" onClick={p.onSwapFrom}>Đổi</button></> : <>Chạm bản đồ để chọn, hoặc <button className="link" onClick={p.onLocate}>dùng vị trí của tôi</button></>}</dd>
        <dt>Đến</dt><dd>{trip.to.name}</dd>
      </dl>
      <div className="modes" role="group" aria-label="Phương tiện">{MODES.map((m) => <button key={m} aria-pressed={m === trip.mode} onClick={() => p.onMode(m)}>{TRAVEL_MODES[m].label}</button>)}</div>
      {p.message && <p className="note" role="status">{p.message}</p>}
      {r && <>
        <div className="sum"><strong>{formatDuration(r.durationS)}</strong><span>{formatDistance(r.distanceKm)}, chưa tính kẹt xe</span></div>
        {r.ferry && <p className="note">Tuyến này có đoạn đi phà. Hãy kiểm tra giờ chạy.</p>}
        {gap! > 200 && <p className="note">Điểm {r.startGapM > r.endGapM ? 'xuất phát' : 'đến'} cách con đường gần nhất trong dữ liệu {formatDistance(gap! / 1000)}. Nơi này nằm ngoài các thành phố có bản đồ chi tiết.</p>}
        <button className="primary wide" onClick={p.onStart}>Bắt đầu đi</button>
        <ol>{r.steps.map((s, i) => <li key={i}><span>{s.text}</span>{s.distanceKm > 0 && <em>{formatDistance(s.distanceKm)}</em>}</li>)}</ol>
      </>}
    </section>
  );
}

export function PacksPanel(p: { packs: Pack[]; states: Record<string, PackState>; online: boolean; onChange: () => void; onShow: (p: Pack) => void; onClose: () => void }) {
  const [busy, setBusy] = useState<{ id: string; done: number } | null>(null), [err, setErr] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const get = async (list: Pack[]) => {
    setErr(null); abort.current = new AbortController();
    try {
      for (const k of list) { setBusy({ id: k.id, done: 0 }); await downloadPack(k, (done) => setBusy({ id: k.id, done }), abort.current.signal); }
    } catch (e) {
      if (!abort.current.signal.aborted) setErr((e as Error).name === 'QuotaExceededError' ? 'Máy không còn đủ chỗ trống.' : p.online ? (e as Error).message : 'Mất mạng giữa chừng. Phần đã tải xong vẫn được giữ lại.');
    }
    setBusy(null); p.onChange();
  };
  const nat = p.packs.filter((k) => k.national), todo = (k: Pack) => [...nat, k].filter((x) => p.states[x.id] !== 'saved');
  const total = p.packs.reduce((s, k) => s + packBytes(k), 0);
  return (
    <section className="packs">
      <header><h2>Tải để dùng khi không có mạng</h2><Close onClick={p.onClose} /></header>
      <p>Mỗi gói có bản đồ, quán ăn và chỉ đường. Trục đường toàn quốc được tải kèm lần đầu để đi giữa các tỉnh.</p>
      {err && <p className="note" role="alert">{err}</p>}
      <button className="wide" disabled={!!busy || !p.online || p.packs.every((k) => p.states[k.id] === 'saved')} onClick={() => get(p.packs.filter((k) => p.states[k.id] !== 'saved'))}>Tải tất cả ({mb(total)})</button>
      <ul>{p.packs.map((k) => {
        const st = p.states[k.id], size = packBytes(k), b = busy?.id === k.id;
        return (
          <li key={k.id}>
            <button className="name" onClick={() => p.onShow(k)}><strong>{k.name}</strong><span>{b ? `Đang tải ${mb(busy.done)} / ${mb(size)}` : `${mb(size)}${st === 'saved' ? ' · đã tải' : st === 'outdated' ? ' · có bản mới' : ''}`}</span></button>
            {b ? <button onClick={() => abort.current?.abort()}>Dừng</button>
              : st === 'saved' ? <button disabled={!!busy} onClick={() => removePack(k).then(p.onChange)}>Xoá</button>
              : <button disabled={!!busy || !p.online} onClick={() => get(k.national ? [k] : todo(k))}>{st === 'outdated' ? 'Cập nhật' : 'Tải'}</button>}
            {b && <progress value={busy.done} max={size} />}
          </li>
        );
      })}</ul>
    </section>
  );
}

export function AddForm({ at, onSave, onClose }: { at: Spot | null; onSave: (p: Pick) => void; onClose: () => void }) {
  const known = at && !at.id.startsWith('diem-') ? at : null;
  const [name, setName] = useState<string | null>(null), [address, setAddress] = useState<string | null>(null), [link, setLink] = useState(''), [note, setNote] = useState('');
  const n = name ?? known?.name ?? '', a = address ?? known?.address ?? '', yt = link ? parseYouTube(link) : null;
  return (
    <form className="add" onSubmit={(e) => { e.preventDefault(); if (at && n.trim() && (!link || yt)) onSave({ id: `minh-${Date.now()}`, name: n.trim(), address: a.trim(), lng: at.lng, lat: at.lat, note: note.trim(), mine: true, ...yt }); }}>
      <header><h2>Thêm quán</h2><Close onClick={onClose} /></header>
      <p className="note">{at ? `Vị trí: ${known?.name ?? `${at.lat.toFixed(5)}, ${at.lng.toFixed(5)}`}. Chạm chỗ khác trên bản đồ để đổi.` : 'Chạm vào bản đồ để chọn vị trí quán.'}</p>
      <label htmlFor="a-link">Link video YouTube</label>
      <input id="a-link" type="url" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} aria-invalid={!!link && !yt} placeholder="https://www.youtube.com/watch?v=" />
      {link && !yt && <p className="note" role="alert">Đây không phải link video YouTube. Hãy sao chép link từ nút Chia sẻ của video.</p>}
      {yt && <Thumb id={yt.videoId} />}
      <label htmlFor="a-name">Tên quán</label><input id="a-name" required value={n} onChange={(e) => setName(e.target.value)} />
      <label htmlFor="a-addr">Địa chỉ</label><input id="a-addr" value={a} onChange={(e) => setAddress(e.target.value)} />
      <label htmlFor="a-note">Ghi chú</label><input id="a-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Món nên gọi, giờ mở cửa" />
      <button className="primary wide" disabled={!at}>Lưu quán</button>
    </form>
  );
}
