import { useEffect, useState } from 'react';
import { TRAVEL_MODE_LABEL, formatDistance, formatDuration, type TravelMode } from '@vnmap/core';
import { useI18n } from '../i18n';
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
  const { t, lang } = useI18n();
  const [mode, setMode] = useState<TravelMode>('motorbike');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!from) return;
    setLoading(true);
    setError(null);
    onRoute(mode).catch((e) => setError(e.message)).finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from?.lat, from?.lng, to.lat, to.lng, mode, lang]);

  const main = routes[0];
  return (
    <section className="panel">
      <header>
        <h2>{t('common.directions')}</h2>
        <button className="icon" onClick={onClose} aria-label={t('common.close')}>×</button>
      </header>

      <div className="route-ends">
        {from ? (
          <div className="end"><span className="dot from" />{from.label}</div>
        ) : (
          <SearchBox
            near={near}
            placeholder={t('route.from')}
            onSelect={(h) => onFromChange({ lng: h.location.lon, lat: h.location.lat, label: h.name })}
          />
        )}
        <div className="end"><span className="dot to" />{to.label}</div>
      </div>

      <div className="modes" role="tablist">
        {MODES.map((m) => (
          <button key={m} role="tab" aria-selected={m === mode} className={m === mode ? 'active' : ''} onClick={() => setMode(m)}>
            {TRAVEL_MODE_LABEL[lang][m]}
          </button>
        ))}
      </div>

      {loading && <div className="muted">{t('route.searching')}</div>}
      {error && <div className="error">{error}</div>}
      {main && !loading && (
        <>
          <div className="summary">
            <strong>{formatDuration(main.durationS, lang)}</strong> · {formatDistance(main.distanceKm, lang)}
            {routes.length > 1 && <span className="muted"> · {t('route.alternates', { n: routes.length - 1 })}</span>}
          </div>
          <ol className="steps">
            {main.steps.map((s, i) => (
              <li key={i}>
                <span>{s.text}</span>
                {s.distanceKm > 0 && <small>{formatDistance(s.distanceKm, lang)}</small>}
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
