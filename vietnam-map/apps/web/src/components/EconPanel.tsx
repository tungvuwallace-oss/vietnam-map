import { useEffect, useState } from 'react';
import { api } from '../api';
import { econApi, type EconFeatureKind } from '../econApi';
import { useI18n, translate } from '../i18n';
import type { Lang } from '@vnmap/core';
import { Provenance, VerificationBadge } from './Provenance';

interface Props {
  kind: EconFeatureKind;
  id: string;
  onClose: () => void;
  onDirections: (lng: number, lat: number, label: string) => void;
  onOpen: (kind: EconFeatureKind, id: string) => void;
  onInquire?: (target: { type: 'industrial_asset'; id: string; name: string }) => void;
}

/** Gửi báo sai vào hàng đợi góp ý chung (Module F); người duyệt dữ liệu kinh tế xử lý theo econ_ref. */
async function reportWrong(lang: Lang, kind: EconFeatureKind, id: string, name: string, pt?: [number, number]) {
  const message = window.prompt(translate(lang, 'econ.reportPrompt', { name }));
  if (!message || message.trim().length < 5) return;
  try {
    await api.contribute('report_issue', { message: message.trim(), econ_ref: { kind, id }, ...(pt ? { lng: pt[0], lat: pt[1] } : {}) });
    window.alert(translate(lang, 'econ.reportThanks'));
  } catch (e) {
    window.alert((e as Error).message);
  }
}


/** Thẻ chi tiết chủ thể OCOP hoặc KCN/CCN, luôn kèm nguồn gốc và trạng thái xác minh. */
import { SectorChips, useSectorLabel } from './SectorChips';
import { BizProfileBlock, BizProductBlock } from './BizProfile';

export function EconPanel({ kind, id, onClose, onDirections, onOpen, onInquire }: Props) {
  const { t, tl, num: fmt, date: day, lang } = useI18n();
  const sectorLabel = useSectorLabel();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null); setError(null);
    (kind === 'ocop' ? econApi.ocopEntity(id) : econApi.industrial(id, lang))
      .then((d) => (d.redirect ? onOpen(kind, d.redirect) : setData(d)))
      .catch((e) => setError(e.message));
  }, [kind, id, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <section className="panel"><header><h2>{t('common.loadFailed')}</h2><button className="icon" onClick={onClose} aria-label={t('common.close')}>×</button></header><div className="error">{error}</div></section>;
  if (!data) return <section className="panel muted">{t('common.loading')}</section>;

  const rec = kind === 'ocop' ? data.entity : data.asset;
  const pt = rec.geometry?.coordinates as [number, number] | undefined;
  const name = kind === 'ocop' ? rec.display_name : rec.name;
  const local = kind === 'industrial' && rec.name_local && rec.name_local !== rec.name ? rec.name_local : null;

  return (
    <section className="panel econ">
      <header>
        <div>
          <h2>{local ?? name}</h2>
          {local && <div className="muted small-line">{t('invest.originalName')}: {name}</div>}
          <div className="muted">
            {kind === 'ocop' ? `${t('econ.ocopEntity')} · ${tl('et', rec.entity_type)}` : tl('st', rec.subtype)}
          </div>
        </div>
        <button className="icon" onClick={onClose} aria-label={t('common.close')}>×</button>
      </header>

      {kind === 'industrial' && (
        <div className={`status-pill s-${rec.display_class}`}>{tl('d', rec.display_class)}</div>
      )}

      <dl>
        {kind === 'ocop' ? (
          <>
            <dt>{t('sector.label')}</dt><dd>{rec.sectors?.length ? <SectorChips codes={rec.sectors} /> : <span className="muted">{t('sector.unclassified')}</span>}</dd>
            {(rec.address_current || rec.address_source) && <><dt>{t('econ.address')}</dt><dd>{rec.address_current || rec.address_source}</dd></>}
            {rec.address_source && rec.address_current && rec.address_source !== rec.address_current && <><dt>{t('econ.addressSource')}</dt><dd className="muted">{rec.address_source}</dd></>}
            <dt>{t('econ.province')}</dt><dd>{[rec.commune_name_current, rec.province_name_current].filter(Boolean).join(', ') || '—'}</dd>
            {rec.tax_id && <><dt>{t('econ.taxId')}</dt><dd>{rec.tax_id}</dd></>}
            {rec.public_phone && <><dt>{t('econ.phone')}</dt><dd><a href={`tel:${rec.public_phone}`}>{rec.public_phone}</a></dd></>}
            {rec.website && <><dt>{t('econ.website')}</dt><dd><a href={rec.website} target="_blank" rel="noreferrer">{rec.website}</a></dd></>}
            {!pt && <><dt>{t('econ.location')}</dt><dd className="muted">{t('econ.noPoint')}</dd></>}
            {pt && rec.location_source === 'self_declared' && <><dt>{t('econ.location')}</dt><dd className="muted">{t('bizpub.locSelf')}</dd></>}
          </>
        ) : (
          <>
            <dt>{t('econ.province')}</dt><dd>{[rec.commune_name_current, rec.province_name_current].filter(Boolean).join(', ') || '—'}</dd>
            <dt>{t('econ.legal')}</dt><dd>{tl('legal', rec.legal_status)}{rec.decision_no && ` · ${t('econ.decision')} ${rec.decision_no}`}{rec.decision_date && ` (${day(rec.decision_date)})`}</dd>
            <dt>{t('econ.operating')}</dt><dd>{tl('op', rec.operating_status)}</dd>
            <dt>{t('econ.area')}</dt><dd>{t('econ.areaPlanned')} {fmt(rec.area_ha_planned, ' ha')} · {t('econ.areaEstablished')} {fmt(rec.area_ha_established, ' ha')}</dd>
            {rec.occupancy_rate_pct !== null && <><dt>{t('econ.occupancy')}</dt><dd>{fmt(rec.occupancy_rate_pct, '%')} <span className="muted">({t('common.asOf')} {day(rec.occupancy_as_of)})</span></dd></>}
            {rec.infrastructure_developer && <><dt>{t('econ.developer')}</dt><dd>{rec.infrastructure_developer}</dd></>}
            {data.boundaries.length > 0 && (
              <><dt>{t('econ.boundary')}</dt><dd>{data.boundaries.map((b: any) => `${tl('b', b.boundary_type)} (~${fmt(b.area_ha_computed, ' ha')})`).join('; ')}</dd></>
            )}
            {data.legal_basis?.length > 0 && (
              <><dt>{t('econ.legalBasis')}</dt><dd>{data.legal_basis.map((d: any) => `${d.document_no}${d.in_force ? '' : ` — ${t('econ.effectiveFrom', { d: day(d.effective_from) })}`}`).join('; ')}</dd></>
            )}
          </>
        )}
      </dl>

      {kind === 'ocop' && <BizProfileBlock profile={data.profile} />}

      {kind === 'ocop' && (
        <div className="products">
          <h3>{t('econ.products', { n: data.products.length })}</h3>
          {data.products.length === 0 && <div className="muted">{t('econ.noProducts')}</div>}
          <ul>
            {data.products.map((p: any) => (
              <li key={p.id} className={p.public_status !== 'valid' ? 'dim' : ''}>
                <strong>{p.product_name}</strong> {p.star_rating && <span className="stars">{'★'.repeat(p.star_rating)}</span>}
                <div className="small-line">
                  <span className={`sector-chip sc-${p.sector_code ?? 'none'}`}>{sectorLabel(p.sector_code)}</span>
                  {p.product_group && (lang !== 'vi' || !p.sector_code) && <span className="muted"> · {t('sector.sourceGroup')}: {p.product_group}</span>}
                </div>
                {p.product_description && <div className="small-line">{p.product_description}</div>}
                <BizProductBlock profile={p.profile} />
                <div className="muted small-line">
                  <span className={`cert c-${p.public_status}`}>{tl('cert', p.public_status)}</span>
                  {p.valid_until && ` · ${t('econ.validUntil', { d: day(p.valid_until) })}`}
                  {p.recognition_decision_no && ` · ${t('econ.decision')} ${p.recognition_decision_no}`}
                  {' · '}<VerificationBadge status={p.verification_status} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Provenance p={rec} source={data.source} />
      {rec.verification_notes && <div className="muted small">{t('econ.verifyNote')}: {rec.verification_notes}</div>}

      <div className="actions">
        {kind === 'industrial' && onInquire && <button className="primary" onClick={() => onInquire({ type: 'industrial_asset', id, name: local ?? name })}>{t('econ.inquire')}</button>}
        {pt && <button className={kind === 'industrial' && onInquire ? '' : 'primary'} onClick={() => onDirections(pt[0], pt[1], local ?? name)}>{t('common.directions')}</button>}
        <button onClick={() => reportWrong(lang, kind, id, name, pt)}>{t('econ.report')}</button>
      </div>
      {kind === 'ocop' && !data.managed_by_owner && <a className="small biz-claim-link" href={`#/biz/claim/${encodeURIComponent(id)}`}>{t('bizpub.claim')}</a>}
      {kind === 'ocop' && data.managed_by_owner && <div className="muted tiny">{t('bizpub.managed')}</div>}
    </section>
  );
}
