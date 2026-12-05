import { LAYER_INFO, type EconLayerKey } from '../map/econLayers';

interface Props {
  active: Record<EconLayerKey, boolean>;
  counts: Partial<Record<EconLayerKey, number>>;
  error?: string | null;
  onToggle: (key: EconLayerKey) => void;
}

/** Bật/tắt lớp OCOP, KCN, CCN kèm chú giải trạng thái. */
export function LayerPanel({ active, counts, error, onToggle }: Props) {
  const anyIndustrial = active.parks || active.clusters;
  return (
    <section className="panel layers">
      <div className="layers-head">Lớp dữ liệu kinh tế</div>
      {(Object.keys(LAYER_INFO) as EconLayerKey[]).map((k) => (
        <label key={k} className="layer-toggle">
          <input type="checkbox" checked={active[k]} onChange={() => onToggle(k)} />
          <span className="swatch" style={{ background: LAYER_INFO[k].color }} />
          <span>{LAYER_INFO[k].label}</span>
          {active[k] && counts[k] !== undefined && <small className="muted">{counts[k]} điểm</small>}
        </label>
      ))}
      {active.ocop && (
        <div className="legend">
          <span><i className="dot" style={{ background: '#b8860b' }} /> 5★</span>
          <span><i className="dot" style={{ background: '#2e7d32' }} /> 4★</span>
          <span><i className="dot" style={{ background: '#66a96a' }} /> 3★</span>
          <span><i className="dot" style={{ background: '#9e9e9e' }} /> chưa có SP còn hạn</span>
        </div>
      )}
      {anyIndustrial && (
        <div className="legend">
          <span><i className="dot" style={{ background: '#6a1b9a' }} /> đang hoạt động</span>
          <span><i className="dot" style={{ background: '#ffcc80', borderColor: '#6a1b9a' }} /> đang xây dựng</span>
          <span><i className="dot hollow" style={{ borderColor: '#6a1b9a' }} /> quy hoạch</span>
          <span><i className="dot" style={{ background: '#bdbdbd' }} /> tạm dừng / chưa rõ</span>
          <span><i className="line dashed" /> ranh giới quy hoạch</span>
          <span><i className="line" /> ranh giới thực tế</span>
        </div>
      )}
      {error && <div className="error">{error}</div>}
      <div className="muted tiny">Chỉ hiện địa điểm có toạ độ đủ chính xác và có nguồn. Số liệu tổng hợp xem ở <a href="#/coverage">trang độ phủ</a>.</div>
    </section>
  );
}
