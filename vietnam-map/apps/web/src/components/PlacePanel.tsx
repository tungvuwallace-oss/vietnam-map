import type { Picked } from '../App';
import { categoryLabel } from '../labels';

interface Props {
  picked: Picked;
  onDirections: () => void;
  onReport: () => void;
  onClose: () => void;
}

export function PlacePanel({ picked, onDirections, onReport, onClose }: Props) {
  const p = picked.place;
  return (
    <section className="panel">
      <header>
        <div>
          <h2>{picked.label}</h2>
          {p && <div className="muted">{categoryLabel(p.category, p.subcategory)}{p.verified && ' · ✓ Đã xác minh'}</div>}
        </div>
        <button className="icon" onClick={onClose} aria-label="Đóng">×</button>
      </header>

      {p && (
        <dl>
          {p.address && (<><dt>Địa chỉ</dt><dd>{[p.address, p.province].filter(Boolean).join(', ')}</dd></>)}
          {p.phone && (<><dt>Điện thoại</dt><dd><a href={`tel:${p.phone}`}>{p.phone}</a></dd></>)}
          {p.opening_hours && (<><dt>Giờ mở cửa</dt><dd>{p.opening_hours}</dd></>)}
          {p.website && (<><dt>Website</dt><dd><a href={p.website} target="_blank" rel="noreferrer">{p.website}</a></dd></>)}
          {p.ocop && p.ocop.length > 0 && (
            <><dt>Sản phẩm OCOP</dt><dd>{p.ocop.map((o) => `${o.name} (${'★'.repeat(o.stars)})`).join(', ')}</dd></>
          )}
        </dl>
      )}

      <div className="actions">
        <button className="primary" onClick={onDirections}>Chỉ đường</button>
        <button onClick={onReport}>{p ? 'Sửa / báo lỗi' : 'Thêm địa điểm / báo lỗi'}</button>
      </div>
      <div className="muted small">{picked.lat.toFixed(5)}, {picked.lng.toFixed(5)}</div>
    </section>
  );
}
