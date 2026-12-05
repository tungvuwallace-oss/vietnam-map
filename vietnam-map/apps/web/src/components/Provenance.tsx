import { type Provenance as P, type SourceInfo } from '../econApi';
import { useI18n } from '../i18n';

export function VerificationBadge({ status }: { status: string }) {
  const { tl } = useI18n();
  return <span className={`vbadge v-${status}`}>{status === 'official_verified' ? '✓ ' : ''}{tl('v', status)}</span>;
}

/** Khối nguồn gốc dữ liệu: nguồn, ngày thu thập, ngày xác minh gần nhất. */
export function Provenance({ p, source }: { p: P; source?: SourceInfo | null }) {
  const { t, date } = useI18n();
  return (
    <div className="provenance">
      <div><VerificationBadge status={p.verification_status} /></div>
      <div>
        {t('common.source')}: <a href={p.source_url} target="_blank" rel="noreferrer">{p.source_title || source?.source_name || p.source_id}</a>
        {source && <span className="muted"> · {source.source_owner}</span>}
      </div>
      <div className="muted">{t('common.collected')} {date(p.collected_at)} · {t('common.lastVerified')} {date(p.last_verified_at)}</div>
      {source?.license_or_terms && <div className="muted">{t('common.terms')}: {source.license_or_terms}</div>}
    </div>
  );
}
