import { useEffect, useState } from 'react';
import { econApi } from '../econApi';
import { AdminNav } from './AdminNav';

const day = (s?: string | null) => (s ? new Date(s).toLocaleDateString('vi-VN') : '—');

/** Độ phủ và độ mới dữ liệu kinh tế theo tỉnh và theo nguồn — /#/coverage (công khai). */
export function CoveragePage() {
  const [c, setC] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { econApi.coverage().then(setC).catch((e) => setError(e.message)); }, []);

  if (error) return <div className="admin"><AdminNav current="coverage" /><div className="error">{error}</div></div>;
  if (!c) return <div className="admin"><AdminNav current="coverage" /><p className="muted">Đang tải…</p></div>;
  const t = c.totals;
  const max = Math.max(1, ...c.provinces.map((p: any) => p.ocop_entities + p.industrial_parks + p.industrial_clusters));

  return (
    <div className="admin">
      <AdminNav current="coverage" />
      <h1>Độ phủ dữ liệu OCOP · KCN · CCN</h1>
      <p className="muted">Cập nhật {new Date(c.generated_at).toLocaleString('vi-VN')}. Chỉ tính bản ghi đã xuất bản, có nguồn, chưa bị loại hoặc gộp.</p>

      <div className="tiles">
        <Tile label="Chủ thể OCOP" value={t.ocop_entities} sub={`${t.ocop_entities_without_point} chưa có vị trí chính xác`} />
        <Tile label="Sản phẩm OCOP còn hạn" value={t.ocop_products_valid} sub={`${t.ocop_products_expired} đã hết hạn`} />
        <Tile label="Khu công nghiệp" value={t.industrial_parks} />
        <Tile label="Cụm công nghiệp" value={t.industrial_clusters} sub={`${t.industrial_without_point} KCN/CCN thiếu toạ độ`} />
        <Tile label="Tỉnh chưa có dữ liệu" value={t.provinces_without_data} sub={`trên ${t.provinces} tỉnh/thành`} />
      </div>

      <h2>Theo tỉnh/thành</h2>
      <table>
        <thead><tr><th>Tỉnh/thành</th><th>Chủ thể OCOP</th><th>đã xác minh</th><th>chưa có điểm</th><th>SP còn hạn</th><th>SP hết hạn</th><th>KCN</th><th>CCN</th><th>Thu thập gần nhất</th><th /></tr></thead>
        <tbody>
          {c.provinces.map((p: any) => {
            const total = p.ocop_entities + p.industrial_parks + p.industrial_clusters;
            return (
              <tr key={p.province_id} className={total === 0 ? 'empty' : ''}>
                <td>{p.province_name}</td>
                <td>{p.ocop_entities}</td><td>{p.ocop_entities_verified}</td><td>{p.ocop_entities_without_point}</td>
                <td>{p.ocop_products_valid}</td><td>{p.ocop_products_expired}</td>
                <td>{p.industrial_parks}</td><td>{p.industrial_clusters}</td>
                <td>{day(p.last_collected_at)}</td>
                <td className="bar-cell"><span className="bar" style={{ width: `${(total / max) * 100}%` }} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {c.unmatched_provinces.length > 0 && (
        <>
          <h2>Tên tỉnh không khớp danh mục 34 tỉnh</h2>
          <ul>{c.unmatched_provinces.map((u: any, i: number) => <li key={i}>{u.table_name}: "{u.province}" — {u.n} bản ghi</li>)}</ul>
        </>
      )}

      <h2>Nguồn dữ liệu</h2>
      <table>
        <thead><tr><th>Mã</th><th>Nguồn</th><th>Loại</th><th>Bản ghi</th><th>Thu thập gần nhất</th><th>Truy cập gần nhất</th></tr></thead>
        <tbody>
          {c.sources.map((s: any) => (
            <tr key={s.source_id}><td>{s.source_id}</td><td>{s.source_name}<div className="muted">{s.source_owner}</div></td><td>{s.source_type}</td>
              <td>{s.records}</td><td>{day(s.last_collected_at)}</td><td>{day(s.last_accessed_at)}</td></tr>
          ))}
        </tbody>
      </table>

      <h2>Số liệu tổng hợp</h2>
      <p className="muted">Số liệu thống kê của cơ quan nhà nước — <strong>không</strong> phải danh sách địa điểm, không hiển thị trên bản đồ.</p>
      {c.aggregate_stats.length === 0 ? <p className="muted">Chưa nhập.</p> : (
        <table>
          <thead><tr><th>Chỉ tiêu</th><th>Phạm vi</th><th>Giá trị</th><th>Tính đến</th><th>Nguồn</th></tr></thead>
          <tbody>
            {c.aggregate_stats.map((s: any, i: number) => (
              <tr key={i}><td>{s.indicator_name}</td><td>{s.scope}</td><td>{Number(s.value).toLocaleString('vi-VN')} {s.unit}</td><td>{day(s.as_of)}</td>
                <td><a href={s.source_url} target="_blank" rel="noreferrer">{s.source_id}</a></td></tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>Tải dữ liệu</h2>
      <p>
        {['ocop-entities', 'industrial-parks', 'industrial-clusters', 'industrial-boundaries'].map((l) => (
          <a key={l} className="button" href={econApi.url(`/api/map/export/${l}.geojson`)}>{l}.geojson</a>
        ))}
        {['ocop-products', 'coverage', 'missing-coordinates'].map((l) => (
          <a key={l} className="button" href={econApi.url(`/api/map/export/${l}.csv`)}>{l}.csv</a>
        ))}
      </p>
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: number; sub?: string }) {
  return (
    <div className="tile">
      <div className="tile-value">{value.toLocaleString('vi-VN')}</div>
      <div className="tile-label">{label}</div>
      {sub && <div className="muted tiny">{sub}</div>}
    </div>
  );
}
