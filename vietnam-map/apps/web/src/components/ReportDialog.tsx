import { useState, type FormEvent } from 'react';
import type { Picked } from '../App';
import { api } from '../api';
import { useI18n } from '../i18n';

type Kind = 'report_issue' | 'new_place' | 'edit_place' | 'close_place';

const CATEGORIES = ['amenity', 'shop', 'tourism', 'historic', 'craft', 'office'];

export function ReportDialog({ at, onClose }: { at: Picked; onClose: () => void }) {
  const { t } = useI18n();
  const hasPlace = Boolean(at.place);
  const [kind, setKind] = useState<Kind>(hasPlace ? 'edit_place' : 'report_issue');
  const [message, setMessage] = useState('');
  const [name, setName] = useState(at.place?.name ?? '');
  const [category, setCategory] = useState('amenity');
  const [phone, setPhone] = useState(at.place?.phone ?? '');
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setState('sending');
    const base = { lat: at.lat, lng: at.lng };
    const payload: Record<string, unknown> =
      kind === 'report_issue' ? { ...base, message }
      : kind === 'new_place' ? { ...base, name, category, phone: phone || undefined, note: message || undefined }
      : kind === 'edit_place' ? { placeId: at.place!.id, changes: diff(), note: message || undefined }
      : { placeId: at.place!.id, note: message };
    try {
      await api.contribute(kind, payload);
      setState('done');
    } catch (err) {
      setError((err as Error).message);
      setState('error');
    }
  };

  const diff = () => {
    const c: Record<string, string> = {};
    if (name && name !== at.place?.name) c.name = name;
    if (phone !== (at.place?.phone ?? '')) c.phone = phone;
    return c;
  };

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <form className="dialog" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>{t('report.title')}</h2>
        {state === 'done' ? (
          <>
            <p>{t('report.done')}</p>
            <div className="actions"><button type="button" className="primary" onClick={onClose}>{t('common.close')}</button></div>
          </>
        ) : (
          <>
            <label>{t('report.kind')}
              <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
                <option value="report_issue">{t('report.k.report_issue')}</option>
                {!hasPlace && <option value="new_place">{t('report.k.new_place')}</option>}
                {hasPlace && <option value="edit_place">{t('report.k.edit_place')}</option>}
                {hasPlace && <option value="close_place">{t('report.k.close_place')}</option>}
              </select>
            </label>

            {(kind === 'new_place' || kind === 'edit_place') && (
              <>
                <label>{t('report.name')}<input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} /></label>
                {kind === 'new_place' && (
                  <label>{t('report.category')}
                    <select value={category} onChange={(e) => setCategory(e.target.value)}>
                      {CATEGORIES.map((v) => <option key={v} value={v}>{t(`report.c.${v}`)}</option>)}
                    </select>
                  </label>
                )}
                <label>{t('econ.phone')}<input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" /></label>
              </>
            )}

            <label>{kind === 'report_issue' ? t('report.describe') : t('report.note')}
              <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3}
                required={kind === 'report_issue' || kind === 'close_place'} minLength={kind === 'report_issue' ? 5 : 0} />
            </label>

            {state === 'error' && <div className="error">{error}</div>}
            <div className="actions">
              <button type="button" onClick={onClose}>{t('report.cancel')}</button>
              <button type="submit" className="primary" disabled={state === 'sending'}>
                {state === 'sending' ? t('inq.sending') : t('report.submit')}
              </button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}
