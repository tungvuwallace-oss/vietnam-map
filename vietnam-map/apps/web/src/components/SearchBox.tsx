import { useEffect, useRef, useState } from 'react';
import { api, type PlaceHit } from '../api';
import { categoryLabel } from '../labels';

interface Props {
  near?: { lat: number; lng: number };
  onSelect: (hit: PlaceHit) => void;
  placeholder?: string;
}

/** Ô tìm kiếm: gõ có dấu hoặc không dấu đều được, gợi ý sau 250 ms. */
export function SearchBox({ near, onSelect, placeholder = 'Tìm địa điểm, địa chỉ…' }: Props) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<PlaceHit[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const ctrl = useRef<AbortController | null>(null);

  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(async () => {
      ctrl.current?.abort();
      ctrl.current = new AbortController();
      try {
        const res = await api.search(q, near, ctrl.current.signal);
        setHits(res.results);
        setError(null);
        setOpen(true);
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setError((e as Error).message);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [q, near?.lat, near?.lng]);

  return (
    <div className="search">
      <input
        type="search"
        value={q}
        placeholder={placeholder}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => setOpen(true)}
        aria-label={placeholder}
      />
      {error && <div className="error">{error}</div>}
      {open && hits.length > 0 && (
        <ul className="results">
          {hits.map((h) => (
            <li key={h.id}>
              <button onClick={() => { onSelect(h); setOpen(false); setQ(h.name); }}>
                <strong>{h.name}</strong>
                {h.verified && <span className="badge" title="Đã xác minh">✓</span>}
                <small>{[categoryLabel(h.category, h.subcategory), h.address, h.province].filter(Boolean).join(' · ')}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && q.trim().length >= 2 && hits.length === 0 && !error && (
        <div className="hint">Không thấy kết quả. Bấm lên bản đồ để chọn điểm, hoặc báo cho chúng tôi địa điểm còn thiếu.</div>
      )}
    </div>
  );
}
