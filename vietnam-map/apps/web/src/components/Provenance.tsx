import { VERIFICATION_LABEL, type Provenance as P, type SourceInfo } from '../econApi';

export function VerificationBadge({ status }: { status: string }) {
  return <span className={`vbadge v-${status}`}>{status === 'official_verified' ? '✓ ' : ''}{VERIFICATION_LABEL[status] ?? status}</span>;
}

const day = (s?: string | null) => (s ? new Date(s).toLocaleDateString('vi-VN') : '—');

/** Khối nguồn gốc dữ liệu: nguồn, ngày thu thập, ngày xác minh gần nhất. */
export function Provenance({ p, source }: { p: P; source?: SourceInfo | null }) {
  return (
    <div className="provenance">
      <div><VerificationBadge status={p.verification_status} /></div>
      <div>
        Nguồn: <a href={p.source_url} target="_blank" rel="noreferrer">{p.source_title || source?.source_name || p.source_id}</a>
        {source && <span className="muted"> · {source.source_owner}</span>}
      </div>
      <div className="muted">Thu thập {day(p.collected_at)} · Xác minh gần nhất {day(p.last_verified_at)}</div>
      {source?.license_or_terms && <div className="muted">Điều khoản: {source.license_or_terms}</div>}
    </div>
  );
}
