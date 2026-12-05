import { LAYER_INFO, type EconLayerKey } from '../map/econLayers';
import { OCOP_SECTORS, OCOP_SECTOR_LABEL } from '@vnmap/core';
import { useI18n } from '../i18n';

interface Props {
  active: Record<EconLayerKey, boolean>;
  counts: Partial<Record<EconLayerKey, number>>;
  error?: string | null;
  onToggle: (key: EconLayerKey) => void;
  sector: string | null;
  onSector: (s: string | null) => void;
}

/** Bật/tắt lớp OCOP, KCN, CCN kèm chú giải trạng thái. */
export function LayerPanel({ active, counts, error, onToggle, sector, onSector }: Props) {
  const { t, lang } = useI18n();
  const anyIndustrial = active.parks || active.clusters;
  return (
    <section className="panel layers">
      <div className="layers-head">{t('layers.title')}</div>
      {(Object.keys(LAYER_INFO) as EconLayerKey[]).map((k) => (
        <label key={k} className="layer-toggle">
          <input type="checkbox" checked={active[k]} onChange={() => onToggle(k)} />
          <span className="swatch" style={{ background: LAYER_INFO[k].color }} />
          <span>{t(`layers.${k}`)}</span>
          {active[k] && counts[k] !== undefined && <small className="muted">{t('layers.points', { n: counts[k]! })}</small>}
        </label>
      ))}
      {active.ocop && (
        <label className="sector-filter">
          <span>{t('sector.label')}</span>
          <select value={sector ?? ''} onChange={(e) => onSector(e.target.value || null)}>
            <option value="">{t('sector.all')}</option>
            {OCOP_SECTORS.map((s) => <option key={s} value={s}>{OCOP_SECTOR_LABEL[lang][s]}</option>)}
          </select>
        </label>
      )}
      {active.ocop && (
        <div className="legend">
          <span><i className="dot" style={{ background: '#b8860b' }} /> 5★</span>
          <span><i className="dot" style={{ background: '#2e7d32' }} /> 4★</span>
          <span><i className="dot" style={{ background: '#66a96a' }} /> 3★</span>
          <span><i className="dot" style={{ background: '#9e9e9e' }} /> {t('layers.noValid')}</span>
        </div>
      )}
      {anyIndustrial && (
        <div className="legend">
          <span><i className="dot" style={{ background: '#6a1b9a' }} /> {t('layers.operating')}</span>
          <span><i className="dot" style={{ background: '#ffcc80', borderColor: '#6a1b9a' }} /> {t('layers.construction')}</span>
          <span><i className="dot hollow" style={{ borderColor: '#6a1b9a' }} /> {t('layers.planned')}</span>
          <span><i className="dot" style={{ background: '#bdbdbd' }} /> {t('layers.inactive')}</span>
          <span><i className="line dashed" /> {t('layers.bPlanned')}</span>
          <span><i className="line" /> {t('layers.bActual')}</span>
        </div>
      )}
      {error && <div className="error">{error}</div>}
      <div className="muted tiny">{t('layers.note')} <a href="#/invest">{t('nav.invest')} →</a></div>
    </section>
  );
}
