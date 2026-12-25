import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatDistance } from '@vnmap/core';
import type { Spot } from './App';
import { Close } from './components';
import { dishOf } from './lib/dish';
import { GROUPS } from './lib/food';
import type { LL } from './lib/graph';
import { distM } from './lib/graph';
import { arrange, placeReviews, removeMine, report, ROLES, saveReview, shared, shrink, videoReviews, type Review, type Role, type Sort } from './lib/reviews';

const SORTS: Record<Sort, string> = { new: 'Mới nhất', high: 'Điểm cao nhất', low: 'Điểm thấp nhất', photo: 'Ảnh thực tế' };
const vn = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');
const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString('vi-VN') : '');

export function PlaceCard(p: {
  spot: Spot; km: number | null; me: LL | null; fav: boolean; online: boolean; channel: string;
  onFav: () => void; onGo: () => void; onAdd: () => void; onClose: () => void; onReviewed: () => void; onRemove?: () => void;
}) {
  const { spot, km } = p, v = spot.pick, free = spot.id.startsWith('diem-');
  const [list, setList] = useState<Review[] | null>(null), [sort, setSort] = useState<Sort>('new'), [role, setRole] = useState<Role | null>(null);
  const [writing, setWriting] = useState(false), [fresh, setFresh] = useState<string | null>(null), [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const l = await placeReviews(spot.id).catch(() => []);
    setList([...l, ...(v ? videoReviews(v, p.channel) : [])]);
    return l;
  }, [spot.id, v, p.channel]);
  useEffect(() => { if (!free) load(); }, [load, free, p.online]);

  const scored = useMemo(() => (list ?? []).filter((r) => r.stars !== null), [list]);
  const shown = useMemo(() => arrange(list ?? [], sort, role), [list, sort, role]);
  const dishes = useMemo(() => { // món người ta ghi trong đánh giá, nhiều nhất đứng trước; món theo tên quán đứng đầu
    const n = new Map<string, number>();
    const own = spot.dish || dishOf(spot.name);
    if (own) n.set(own, 1000);
    (list ?? []).forEach((r) => { if (r.dish && r.dish.toLowerCase() !== own.toLowerCase()) n.set(r.dish, (n.get(r.dish) ?? 0) + 1); });
    return [...n].sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [list, spot.name, spot.dish]);
  const stars = scored.map((r) => r.stars!);
  const ask = encodeURIComponent(free ? `${spot.lat},${spot.lng}` : `${spot.name} ${spot.address}`);

  return (
    <section className="place">
      <header><h2 className="neon">{spot.name}</h2><Close onClick={p.onClose} /></header>
      <p className="meta">{[spot.group && GROUPS[spot.group], km !== null && `cách bạn ${formatDistance(km)}`, spot.address || (free && `${spot.lat.toFixed(5)}, ${spot.lng.toFixed(5)}`)].filter(Boolean).join(' · ')}</p>
      {dishes.length > 0 && <div className="dishes" aria-label="Món đặc trưng">{dishes.map(([d, n]) => <span key={d}>{d}{n > 1 && n < 1000 && ` ×${n}`}</span>)}</div>}
      {v?.note && <p>{v.note}</p>}
      {v && !v.mine && !v.checked && <p className="note">Vị trí được ghép theo tên quán trong dữ liệu mở, chưa đối chiếu với video. Hãy xem lại địa chỉ trước khi đi.</p>}
      <div className="actions">
        <button className="primary" onClick={p.onGo}>Chỉ đường</button>
        {!free && <button onClick={() => { setWriting(true); setMsg(null); }}>Viết đánh giá</button>}
        {!free && <button aria-pressed={p.fav} onClick={p.onFav}>{p.fav ? 'Đã lưu' : 'Lưu quán'}</button>}
        {!v && <button onClick={p.onAdd}>{free ? 'Thêm quán ở đây' : 'Gắn video'}</button>}
        {p.onRemove && <button onClick={p.onRemove}>Xoá quán</button>}
      </div>

      {writing && <ReviewForm spot={spot} me={p.me} onCancel={() => setWriting(false)} onDone={async () => {
        setWriting(false); setSort('new'); setRole(null);
        const l = await load(); setFresh(l.filter((r) => r.mine).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.id ?? null);
        setMsg(!shared ? 'Đã lưu trên máy này. Bản này chưa nối máy chủ nên người khác chưa thấy.' : navigator.onLine ? null : 'Đã lưu. Đánh giá sẽ tự gửi khi có mạng.');
        p.onReviewed();
      }} />}
      {msg && <p className="note" role="status">{msg}</p>}

      {!free && !writing && list && (
        <div className="reviews">
          {stars.length > 0 && <div className="score">
            <div><strong>{vn(stars.reduce((a, b) => a + b, 0) / stars.length)}</strong><span>{stars.length} lượt chấm</span></div>
            <button onClick={() => setSort('high')}><strong>{Math.max(...stars)}</strong><span>cao nhất</span></button>
            <button onClick={() => setSort('low')}><strong>{Math.min(...stars)}</strong><span>thấp nhất</span></button>
          </div>}
          {list.length > 0 && <>
            <div className="tabs" role="group" aria-label="Người đánh giá">
              <button aria-pressed={!role} onClick={() => setRole(null)}>Tất cả</button>
              {(Object.keys(ROLES) as Role[]).map((r) => <button key={r} aria-pressed={role === r} onClick={() => setRole(r)}>{ROLES[r]} {list.filter((x) => x.role === r).length}</button>)}
            </div>
            <div className="tabs thin" role="group" aria-label="Sắp xếp">{(Object.keys(SORTS) as Sort[]).map((s) => <button key={s} aria-pressed={sort === s} onClick={() => setSort(s)}>{SORTS[s]}</button>)}</div>
          </>}
          <ol key={`${sort}${role}`}>{shown.map((r, i) => <Item key={r.id} r={r} top={sort === 'new' && i === 0} fresh={r.id === fresh} online={p.online}
            onRemove={async () => { await removeMine(r.id); await load(); p.onReviewed(); }} />)}</ol>
          {!shown.length && <p className="empty">{list.length ? 'Chưa có đánh giá nào thuộc nhóm này.' : 'Chưa ai đánh giá quán này. Bạn ăn rồi thì viết đánh giá đầu tiên nhé.'}</p>}
        </div>
      )}
      {p.online && <a className="more" href={`https://www.google.com/maps/search/?api=1&query=${ask}`} target="_blank" rel="noreferrer">Xem thêm đánh giá trên Google Maps</a>}
    </section>
  );
}

function Item({ r, top, fresh, online, onRemove }: { r: Review; top: boolean; fresh: boolean; online: boolean; onRemove: () => void }) {
  const [told, setTold] = useState<string | null>(null);
  return (
    <li className={`review ${r.role}${top ? ' top' : ''}${fresh ? ' fresh' : ''}`}>
      <div className="who"><strong>{r.author || 'Ẩn danh'}</strong><span className="role">{ROLES[r.role]}</span>{r.stars !== null && <span className="stars" aria-label={`${r.stars} trên 5`}>{r.stars}/5</span>}</div>
      <p className="when">{[top && 'Mới nhất', day(r.createdAt), r.onSite && 'viết tại quán', r.pending && 'chờ gửi'].filter(Boolean).join(' · ')}</p>
      {r.dish && <p className="dish">Đã ăn: {r.dish}</p>}
      {r.text && <p>{r.text}</p>}
      {r.photos.length > 0 && <div className="photos">{r.photos.map((u) => r.video
        ? <a key={u} href={`https://www.youtube.com/watch?v=${r.video.id}&t=${r.video.startS}s`} target="_blank" rel="noreferrer"><img src={u} alt="" loading="lazy" onError={(e) => { e.currentTarget.hidden = true; }} /><span>Xem đúng đoạn trong video</span></a>
        : <img key={u} src={u} alt={`Ảnh ${r.author || 'khách'} chụp ở ${r.placeName}`} loading="lazy" />)}</div>}
      {r.mine && !shared && <button className="link" onClick={onRemove}>Xoá</button>}
      {!r.mine && !r.video && online && (told ? <span className="when">{told}</span> : <button className="link" onClick={() => report(r.id).then(() => setTold('Đã báo cáo.'), (e) => setTold(e.message))}>Báo cáo</button>)}
    </li>
  );
}

function ReviewForm({ spot, me, onDone, onCancel }: { spot: Spot; me: LL | null; onDone: () => void; onCancel: () => void }) {
  const [role, setWho] = useState<'tourist' | 'local'>('tourist'), [stars, setStars] = useState(0), [dish, setDish] = useState(spot.dish || dishOf(spot.name));
  const [text, setText] = useState(''), [author, setAuthor] = useState(''), [photos, setPhotos] = useState<Array<{ b: Blob; u: string }>>([]), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const onSite = !!me && distM(me[0], me[1], spot.lng, spot.lat) < 150;
  return (
    <form className="add" onSubmit={async (e) => {
      e.preventDefault();
      if (!stars) return setErr('Hãy chọn điểm từ 1 đến 5.');
      setBusy(true);
      try { await saveReview({ placeId: spot.id, placeName: spot.name, role, author: author.trim(), stars, dish: dish.trim(), text: text.trim(), onSite, photos: photos.map((x) => x.b) }); onDone(); }
      catch { setErr('Không lưu được đánh giá trên máy này. Có thể máy đã hết chỗ trống.'); setBusy(false); }
    }}>
      <fieldset><legend>Bạn là</legend><div className="tabs">{(['tourist', 'local'] as const).map((r) => <button type="button" key={r} aria-pressed={role === r} onClick={() => setWho(r)}>{ROLES[r]}</button>)}</div></fieldset>
      <fieldset><legend>Chấm điểm</legend><div className="rate">{[1, 2, 3, 4, 5].map((n) => <button type="button" key={n} aria-pressed={stars === n} aria-label={`${n} trên 5`} onClick={() => { setStars(n); setErr(null); }}>{n}</button>)}</div></fieldset>
      <label htmlFor="r-dish">Món đã ăn</label><input id="r-dish" maxLength={60} value={dish} onChange={(e) => setDish(e.target.value)} />
      <label htmlFor="r-text">Nhận xét</label><textarea id="r-text" rows={3} maxLength={1500} value={text} onChange={(e) => setText(e.target.value)} placeholder="Vị thế nào, giá bao nhiêu, có đáng quay lại không" />
      <label htmlFor="r-photo">Ảnh thực tế (tối đa 3)</label>
      <input id="r-photo" type="file" accept="image/*" multiple disabled={photos.length >= 3} onChange={async (e) => {
        const f = [...(e.target.files ?? [])].slice(0, 3 - photos.length); e.target.value = '';
        try { const n = await Promise.all(f.map(shrink)); setPhotos((l) => [...l, ...n.map((b) => ({ b, u: URL.createObjectURL(b) }))].slice(0, 3)); } catch { setErr('Không đọc được ảnh này. Hãy thử ảnh JPG hoặc PNG.'); }
      }} />
      {photos.length > 0 && <div className="photos">{photos.map((x) => <button type="button" key={x.u} aria-label="Bỏ ảnh này" onClick={() => setPhotos((l) => l.filter((y) => y !== x))}><img src={x.u} alt="" /></button>)}</div>}
      <label htmlFor="r-name">Tên hiển thị</label><input id="r-name" maxLength={40} value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Để trống nếu muốn ẩn danh" />
      {onSite && <p className="note">Bạn đang ở quán nên đánh giá sẽ có nhãn "viết tại quán". Vị trí của bạn không được gửi đi.</p>}
      {err && <p className="note" role="alert">{err}</p>}
      <div className="actions"><button className="primary" disabled={busy}>{busy ? 'Đang lưu' : 'Đăng đánh giá'}</button><button type="button" onClick={onCancel}>Huỷ</button></div>
    </form>
  );
}
