import { useState } from 'react';
import { INQUIRY_CONSENT_VERSION } from '@vnmap/core';
import { investApi, InquiryError } from '../econApi';
import { useI18n } from '../i18n';

export interface InquiryTarget { type: 'province' | 'industrial_asset'; id: string; name: string }

// Danh sách gợi ý; tên quốc gia hiển thị theo ngôn ngữ giao diện (Intl.DisplayNames).
const COUNTRIES = ['US', 'CN', 'JP', 'KR', 'SG', 'HK', 'TW', 'DE', 'FR', 'GB', 'NL', 'AU', 'CA', 'TH', 'MY', 'IN', 'VN'];

/** Biểu mẫu kết nối nhà đầu tư → địa phương. Tối thiểu dữ liệu cá nhân, bắt buộc đồng ý, có bẫy bot. */
export function InquiryDialog({ target, onClose }: { target: InquiryTarget; onClose: () => void }) {
  const { t, edition, lang, country } = useI18n();
  const [f, setF] = useState<Record<string, string>>({ investor_country: edition.suggestedCountry });
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState<number | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const set = (k: string) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const err = (k: string) => errors[k] && <div className="error small">{t(`inq.err.${k}`)}</div>;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErrors({}); setFailure(null);
    try {
      const r = await investApi.inquire({
        ...f, edition: edition.id, lang, target_type: target.type, target_id: target.id,
        consent, consent_version: INQUIRY_CONSENT_VERSION,
      });
      setDone(r.id);
    } catch (x) {
      if (x instanceof InquiryError && Object.keys(x.fields).length) setErrors(x.fields);
      else setFailure(t('inq.err.generic', { msg: (x as Error).message }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dialog-backdrop" role="dialog" aria-modal="true" aria-labelledby="inq-title">
      <form className="dialog inquiry" onSubmit={submit}>
        <header><h2 id="inq-title">{t('inq.title')}</h2><button type="button" className="icon" onClick={onClose} aria-label={t('common.close')}>×</button></header>
        <div className="muted">{t('inq.target')}: <strong>{target.name}</strong></div>
        {done !== null ? (
          <>
            <p className="ok">{t('inq.done', { id: done })}</p>
            <div className="actions"><button type="button" className="primary" onClick={onClose}>{t('common.close')}</button></div>
          </>
        ) : (
          <>
            <label>{t('inq.org')}<input value={f.organization ?? ''} onChange={set('organization')} maxLength={200} /></label>
            <div className="row2">
              <label>{t('inq.country')}
                <select value={f.investor_country ?? ''} onChange={set('investor_country')}>
                  <option value="">{t('inq.chooseCountry')}</option>
                  {COUNTRIES.map((c) => <option key={c} value={c}>{country(c)}</option>)}
                </select>
              </label>
              <label>{t('inq.sector')}<input value={f.sector ?? ''} onChange={set('sector')} maxLength={120} /></label>
            </div>
            <div className="row2">
              <label>{t('inq.land')}<input type="number" min={0} step="0.1" value={f.land_need_ha ?? ''} onChange={set('land_need_ha')} />{err('land_need_ha')}</label>
              <label>{t('inq.timeline')}<input value={f.timeline ?? ''} onChange={set('timeline')} maxLength={120} /></label>
            </div>
            <label>{t('inq.message')}<textarea required minLength={10} maxLength={4000} rows={5} value={f.message ?? ''} onChange={set('message')} />{err('message')}</label>
            <div className="row2">
              <label>{t('inq.name')}<input value={f.contact_name ?? ''} onChange={set('contact_name')} maxLength={120} autoComplete="name" /></label>
              <label>{t('inq.email')}<input type="email" required value={f.contact_email ?? ''} onChange={set('contact_email')} autoComplete="email" />{err('contact_email')}</label>
            </div>
            {/* Bẫy bot: người dùng không thấy ô này */}
            <input className="hp" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website ?? ''} onChange={set('website')} />
            <label className="consent"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} required /> {t('inq.consent')}</label>
            {err('consent')}
            <div className="muted tiny">{t('inq.privacy')}</div>
            {failure && <div className="error">{failure}</div>}
            <div className="actions"><button className="primary" disabled={busy}>{busy ? t('inq.sending') : t('inq.submit')}</button></div>
          </>
        )}
      </form>
    </div>
  );
}
