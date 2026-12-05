import { useI18n } from '../i18n';
import type { Picked } from '../App';
import { categoryLabel } from '../labels';

interface Props {
  picked: Picked;
  onDirections: () => void;
  onReport: () => void;
  onClose: () => void;
}

export function PlacePanel({ picked, onDirections, onReport, onClose }: Props) {
  const { t } = useI18n();
  const p = picked.place;
  return (
    <section className="panel">
      <header>
        <div>
          <h2>{picked.label}</h2>
          {p && <div className="muted">{categoryLabel(p.category, p.subcategory)}{p.verified && ` · ${t('place.verified')}`}</div>}
        </div>
        <button className="icon" onClick={onClose} aria-label={t('common.close')}>×</button>
      </header>

      {p && (
        <dl>
          {p.address && (<><dt>{t('econ.address')}</dt><dd>{[p.address, p.province].filter(Boolean).join(', ')}</dd></>)}
          {p.phone && (<><dt>{t('econ.phone')}</dt><dd><a href={`tel:${p.phone}`}>{p.phone}</a></dd></>)}
          {p.opening_hours && (<><dt>{t('place.hours')}</dt><dd>{p.opening_hours}</dd></>)}
          {p.website && (<><dt>{t('econ.website')}</dt><dd><a href={p.website} target="_blank" rel="noreferrer">{p.website}</a></dd></>)}
          {p.ocop && p.ocop.length > 0 && (
            <><dt>{t('place.ocop')}</dt><dd>{p.ocop.map((o) => `${o.name} (${'★'.repeat(o.stars)})`).join(', ')}</dd></>
          )}
        </dl>
      )}

      <div className="actions">
        <button className="primary" onClick={onDirections}>{t('common.directions')}</button>
        <button onClick={onReport}>{p ? t('place.edit') : t('place.add')}</button>
      </div>
      <div className="muted small">{picked.lat.toFixed(5)}, {picked.lng.toFixed(5)}</div>
    </section>
  );
}
