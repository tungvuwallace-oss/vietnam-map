import { useEffect, useState } from 'react';
import { TRAVEL_MODES, formatDistance, formatDuration, type TravelMode } from '@vnmap/core';
import type { Picked } from '../App';
import type { Route } from '../api';
import { SearchBox } from './SearchBox';

interface Props {
  from: Picked | null;
  to: Picked;
  near?: { lat: number; lng: number };
  routes: Route[];
  onFromChange: (p: Picked) => void;
  onRoute: (mode: TravelMode) => Promise<void>;
  onClose: () => void;
}

const MODES: TravelMode[] = ['motorbike', 'car', 'bike', 'foot'];

export function RoutePanel({ from, to, near, routes, onFromChange, onRoute, onClose }: Props) {
  const [mode, setMode] = useState<TravelMode>('motorbike');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!from) return;
    setLoading(true);
    setError(null);
    onRoute(mode).catch((e) => setError(e.message)).finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from?.lat, from?.lng, to.lat, to.lng, mode]);

  const main = routes[0];
  return (
    <section className="panel">
      <header>
        <h2>Chỉ đường</h2>
        <button className="icon" onClick={onClose} aria-label="Đóng">×</button>
      </header>

      <div className="route-ends">
        {from ? (
          <div className="end"><span className="dot from" />{from.label}</div>
        ) : (
          <SearchBox
            near={near}
            placeholder="Chọn điểm xuất phát…"
            onSelect={(h) => onFromChange({ lng: h.location.lon, lat: h.location.lat, label: h.name })}
          />
        )}
        <div className="end"><span className="dot to" />{to.label}</div>
      </div>

      <div className="modes" role="tablist">
        {MODES.map((m) => (
          <button key={m} role="tab" aria-selected={m === mode} className={m === mode ? 'active' : ''} onClick={() => setMode(m)}>
            {TRAVEL_MODES[m].label}
          </button>
        ))}
      </div>

      {loading && <div className="muted">Đang tìm đường…</div>}
      {error && <div className="error">{error}</div>}
      {main && !loading && (
        <>
          <div className="summary">
            <strong>{formatDuration(main.durationS)}</strong> · {formatDistance(main.distanceKm)}
            {routes.length > 1 && <span className="muted"> · {routes.length - 1} tuyến khác (màu nhạt)</span>}
          </div>
          <ol className="steps">
            {main.steps.map((s, i) => (
              <li key={i}>
                <span>{s.text}</span>
                {s.distanceKm > 0 && <small>{formatDistance(s.distanceKm)}</small>}
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
