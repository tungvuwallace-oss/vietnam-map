import { useEffect, useState } from 'react';
import { api } from '../api';
import { econApi, CERT_LABEL, DISPLAY_LABEL, ENTITY_TYPE_LABEL, SUBTYPE_LABEL, BOUNDARY_LABEL, LEGAL_LABEL, OPERATING_LABEL, type EconFeatureKind } from '../econApi';
import { Provenance, VerificationBadge } from './Provenance';

interface Props {
  kind: EconFeatureKind;
  id: string;
  onClose: () => void;
  onDirections: (lng: number, lat: number, label: string) => void;
  onOpen: (kind: EconFeatureKind, id: string) => void;
}

/** Gửi báo sai vào hàng đợi góp ý chung (Module F); người duyệt dữ liệu kinh tế xử lý theo econ_ref. */
async function reportWrong(kind: EconFeatureKind, id: string, name: string, pt?: [number, number]) {
  const message = window.prompt(`Thông tin nào của "${name}" chưa đúng? (ghi rõ, kèm nguồn nếu có)`);
  if (!message || message.trim().length < 5) return;
  try {
    await api.contribute('report_issue', { message: message.trim(), econ_ref: { kind, id }, ...(pt ? { lng: pt[0], lat: pt[1] } : {}) });
    window.alert('Cảm ơn bạn! Góp ý đã vào hàng đợi duyệt.');
  } catch (e) {
    window.alert((e as Error).message);
  }
}

const fmt = (n?: number | null, unit = '') => (n === null || n === undefined ? '—' : `${n.toLocaleString('vi-VN')}${unit}`);
const day = (s?: string | null) => (s ? new Date(s).toLocaleDateString('vi-VN') : '—');

/** Thẻ chi tiết chủ thể OCOP hoặc KCN/CCN, luôn kèm nguồn gốc và trạng thái xác minh. */
export function EconPanel({ kind, id, onClose, onDirections, onOpen }: Props) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null); setError(null);
    (kind === 'ocop' ? econApi.ocopEntity(id) : econApi.industrial(id))
      .then((d) => (d.redirect ? onOpen(kind, d.redirect) : setData(d)))
      .catch((e) => setError(e.message));
  }, [kind, id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <section className="panel"><header><h2>Không tải được</h2><button className="icon" onClick={onClose}>×</button></header><div className="error">{error}</div></section>;
  if (!data) return <section className="panel muted">Đang tải…</section>;

  const rec = kind === 'ocop' ? data.entity : data.asset;
  const pt = rec.geometry?.coordinates as [number, number] | undefined;
  const name = kind === 'ocop' ? rec.display_name : rec.name;

  return (
    <section className="panel econ">
      <header>
        <div>
          <h2>{name}</h2>
          <div className="muted">
            {kind === 'ocop' ? `Chủ thể OCOP · ${ENTITY_TYPE_LABEL[rec.entity_type] ?? rec.entity_type}` : SUBTYPE_LABEL[rec.subtype] ?? rec.subtype}
          </div>
        </div>
        <button className="icon" onClick={onClose} aria-label="Đóng">×</button>
      </header>

      {kind === 'industrial' && (
        <div className={`status-pill s-${rec.display_class}`}>{DISPLAY_LABEL[rec.display_class]}</div>
      )}

      <dl>
        {kind === 'ocop' ? (
          <>
            {(rec.address_current || rec.address_source) && <><dt>Địa chỉ</dt><dd>{rec.address_current || rec.address_source}</dd></>}
            {rec.address_source && rec.address_current && rec.address_source !== rec.address_current && <><dt>Địa chỉ theo nguồn</dt><dd className="muted">{rec.address_source}</dd></>}
            <dt>Tỉnh/thành</dt><dd>{[rec.commune_name_current, rec.province_name_current].filter(Boolean).join(', ') || '—'}</dd>
            {rec.tax_id && <><dt>Mã số thuế</dt><dd>{rec.tax_id}</dd></>}
            {rec.public_phone && <><dt>Điện thoại</dt><dd><a href={`tel:${rec.public_phone}`}>{rec.public_phone}</a></dd></>}
            {rec.website && <><dt>Website</dt><dd><a href={rec.website} target="_blank" rel="noreferrer">{rec.website}</a></dd></>}
            {!pt && <><dt>Vị trí</dt><dd className="muted">Chưa có toạ độ đủ chính xác để đánh dấu</dd></>}
          </>
        ) : (
          <>
            <dt>Tỉnh/thành</dt><dd>{[rec.commune_name_current, rec.province_name_current].filter(Boolean).join(', ') || '—'}</dd>
            <dt>Pháp lý</dt><dd>{LEGAL_LABEL[rec.legal_status] ?? rec.legal_status}{rec.decision_no && ` · QĐ ${rec.decision_no}`}{rec.decision_date && ` (${day(rec.decision_date)})`}</dd>
            <dt>Hoạt động</dt><dd>{OPERATING_LABEL[rec.operating_status] ?? rec.operating_status}</dd>
            <dt>Diện tích</dt><dd>Quy hoạch {fmt(rec.area_ha_planned, ' ha')} · Thành lập {fmt(rec.area_ha_established, ' ha')}</dd>
            {rec.occupancy_rate_pct !== null && <><dt>Lấp đầy</dt><dd>{fmt(rec.occupancy_rate_pct, '%')} <span className="muted">(số liệu {day(rec.occupancy_as_of)})</span></dd></>}
            {rec.infrastructure_developer && <><dt>Chủ đầu tư hạ tầng</dt><dd>{rec.infrastructure_developer}</dd></>}
            {data.boundaries.length > 0 && (
              <><dt>Ranh giới</dt><dd>{data.boundaries.map((b: any) => `${BOUNDARY_LABEL[b.boundary_type]} (~${fmt(b.area_ha_computed, ' ha')})`).join('; ')}</dd></>
            )}
            {data.legal_basis?.length > 0 && (
              <><dt>Căn cứ</dt><dd>{data.legal_basis.map((d: any) => `${d.document_no}${d.in_force ? '' : ` — hiệu lực từ ${day(d.effective_from)}`}`).join('; ')}</dd></>
            )}
          </>
        )}
      </dl>

      {kind === 'ocop' && (
        <div className="products">
          <h3>Sản phẩm OCOP ({data.products.length})</h3>
          {data.products.length === 0 && <div className="muted">Chưa có sản phẩm được nhập.</div>}
          <ul>
            {data.products.map((p: any) => (
              <li key={p.id} className={p.public_status !== 'valid' ? 'dim' : ''}>
                <strong>{p.product_name}</strong> {p.star_rating && <span className="stars">{'★'.repeat(p.star_rating)}</span>}
                <div className="muted small-line">
                  <span className={`cert c-${p.public_status}`}>{CERT_LABEL[p.public_status]}</span>
                  {p.valid_until && ` · hạn ${day(p.valid_until)}`}
                  {p.recognition_decision_no && ` · QĐ ${p.recognition_decision_no}`}
                  {' · '}<VerificationBadge status={p.verification_status} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Provenance p={rec} source={data.source} />
      {rec.verification_notes && <div className="muted small">Ghi chú xác minh: {rec.verification_notes}</div>}

      <div className="actions">
        {pt && <button className="primary" onClick={() => onDirections(pt[0], pt[1], name)}>Chỉ đường</button>}
        <button onClick={() => reportWrong(kind, id, name, pt)}>Báo sai thông tin</button>
      </div>
    </section>
  );
}
