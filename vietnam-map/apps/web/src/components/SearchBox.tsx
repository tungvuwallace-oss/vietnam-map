import { useI18n } from '../i18n';
import { useEffect, useRef, useState } from 'react';
import { api, type PlaceHit } from '../api';
import { categoryLabel } from '../labels';
import { econApi, SUBTYPE_LABEL } from '../econApi';

export interface EconHit {
  type: 'ocop_entity' | 'ocop_product' | 'industrial_park' | 'industrial_cluster';
  id: string;
  name: string;
  province?: string | null;
  has_point: boolean;
  entity_id?: string | null;
  lat?: number | null;
  lng?: number | null;
}

const ECON_TYPE: Record<string, string> = { ocop_entity: 'Chủ thể OCOP', ocop_product: 'Sản phẩm OCOP', ...SUBTYPE_LABEL };

interface Props {
  near?: { lat: number; lng: number };
  onSelect: (hit: PlaceHit) => void;
  /** Có thì tìm thêm trong dữ liệu OCOP / KCN / CCN. */
  onSelectEcon?: (hit: EconHit) => void;
  placeholder?: string;
}

/** Ô tìm kiếm: gõ có dấu hoặc không dấu đều được, gợi ý sau 250 ms. */
export function SearchBox({ near, onSelect, onSelectEcon, placeholder }: Props) {
  const { t } = useI18n();
  placeholder = placeholder ?? t('search.placeholder');
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<PlaceHit[]>([]);
  const [econHits, setEconHits] = useState<EconHit[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const ctrl = useRef<AbortController | null>(null);

  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); setEconHits([]); return; }
    const t = setTimeout(async () => {
      ctrl.current?.abort();
      ctrl.current = new AbortController();
      const signal = ctrl.current.signal;
      const [places, econ] = await Promise.allSettled([
        api.search(q, near, signal),
        onSelectEcon ? econApi.search(q, signal) : Promise.resolve({ results: [] }),
      ]);
      if (signal.aborted) return;
      setHits(places.status === 'fulfilled' ? places.value.results : []);
      setEconHits(econ.status === 'fulfilled' ? (econ.value.results as EconHit[]) : []);
      setError(places.status === 'rejected' && econ.status === 'rejected' ? (places.reason as Error).message : null);
      setOpen(true);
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
      {open && econHits.length > 0 && onSelectEcon && (
        <ul className="results">
          <li className="results-head">{t('search.econHead')}</li>
          {econHits.map((h) => (
            <li key={`${h.type}:${h.id}`}>
              <button onClick={() => { onSelectEcon(h); setOpen(false); setQ(h.name); }}>
                <strong>{h.name}</strong>
                <small>{[ECON_TYPE[h.type] ?? h.type, h.province, h.has_point ? null : 'chưa có vị trí chính xác'].filter(Boolean).join(' · ')}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && q.trim().length >= 2 && hits.length === 0 && econHits.length === 0 && !error && (
        <div className="hint">{t('search.none')}</div>
      )}
    </div>
  );
}
