import { useEffect, useState } from 'react';
import { api } from '../api';
import { AdminNav } from './AdminNav';

const KIND_LABEL: Record<string, string> = {
  report_issue: 'Báo lỗi', new_place: 'Thêm địa điểm', edit_place: 'Sửa địa điểm',
  close_place: 'Báo đóng cửa', photo: 'Ảnh',
};
const RISK_LABEL: Record<string, string> = { high: 'Rủi ro cao', medium: 'Trung bình', low: 'Thấp' };

/** Trang duyệt đóng góp — mở bằng /#/admin. GĐ1 dùng token đơn giản (ADMIN_TOKEN trong .env). */
export function AdminPage() {
  const [token, setToken] = useState(() => { try { return sessionStorage.getItem('vnmap.admin') ?? ''; } catch { return ''; } });
  const [items, setItems] = useState<any[]>([]);
  const [error, setError] = useState('');

  const load = async (t = token) => {
    try {
      const res = await api.admin.list(t);
      setItems(res.results);
      setError('');
      try { sessionStorage.setItem('vnmap.admin', t); } catch { /* bỏ qua */ }
    } catch (e) {
      setError((e as Error).message);
    }
  };

  useEffect(() => { if (token) load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const review = async (id: number, decision: 'approved' | 'rejected') => {
    const note = decision === 'rejected' ? prompt('Lý do từ chối (không bắt buộc)') ?? undefined : undefined;
    await api.admin.review(token, id, decision, note);
    setItems((xs) => xs.filter((x) => x.id !== id));
  };

  return (
    <div className="admin">
      <AdminNav current="contrib" />
      <h1>Duyệt đóng góp</h1>
      <form onSubmit={(e) => { e.preventDefault(); load(); }} className="token">
        <input type="password" placeholder="Token quản trị" value={token} onChange={(e) => setToken(e.target.value)} />
        <button type="submit">Tải hàng đợi</button>
      </form>
      {error && <div className="error">{error}</div>}
      <p className="muted">{items.length} đóng góp đang chờ — rủi ro cao xếp trước.</p>
      <table>
        <thead><tr><th>#</th><th>Loại</th><th>Mức</th><th>Nội dung</th><th>Vị trí</th><th>Gửi lúc</th><th /></tr></thead>
        <tbody>
          {items.map((c) => (
            <tr key={c.id} className={`risk-${c.risk}`}>
              <td>{c.id}</td>
              <td>{KIND_LABEL[c.kind] ?? c.kind}</td>
              <td>{RISK_LABEL[c.risk]}</td>
              <td><pre>{JSON.stringify(c.payload, null, 1)}</pre></td>
              <td>{c.lat ? <a href={`/#17/${c.lat}/${c.lng}`} target="_blank" rel="noreferrer">Xem</a> : '—'}</td>
              <td>{new Date(c.created_at).toLocaleString('vi-VN')}</td>
              <td className="actions">
                <button className="primary" onClick={() => review(c.id, 'approved')}>Duyệt</button>
                <button onClick={() => review(c.id, 'rejected')}>Từ chối</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
