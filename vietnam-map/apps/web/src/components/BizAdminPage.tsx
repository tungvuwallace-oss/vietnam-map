import { useEffect, useState } from 'react';
import { bizAdminApi } from '../bizApi';
import { AdminNav, useAdminToken } from './AdminNav';

const dt = (s?: string | null) => (s ? new Date(s).toLocaleString('vi-VN') : '—');
const CLAIM_LABEL: Record<string, string> = { pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Từ chối', revoked: 'Thu hồi' };

/** Quản trị cổng doanh nghiệp: duyệt quyền quản lý hồ sơ, duyệt vị trí tự khai, ẩn hồ sơ, khoá tài khoản. */
export function BizAdminPage() {
  const [token, , tokenInput] = useAdminToken();
  const [status, setStatus] = useState('pending');
  const [claims, setClaims] = useState<any[]>([]);
  const [profiles, setProfiles] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    if (!token) return;
    setError(null);
    bizAdminApi.claims(token, status || undefined).then((r) => setClaims(r.results)).catch((e) => setError(e.message));
    bizAdminApi.profiles(token).then((r) => setProfiles(r.results)).catch((e) => setError(e.message));
    bizAdminApi.accounts(token).then((r) => setAccounts(r.results)).catch((e) => setError(e.message));
  };
  useEffect(load, [token, status]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (fn: () => Promise<unknown>) => { try { await fn(); load(); } catch (e) { setError((e as Error).message); } };
  const decide = (id: number, s: string) => {
    const note = window.prompt(s === 'approved' ? 'Ghi chú xác minh (đã gọi số nào, đối chiếu giấy tờ gì):' : 'Lý do (gửi cho người yêu cầu):');
    if (note === null) return;
    act(() => bizAdminApi.decide(token, id, s, note));
  };

  return (
    <div className="admin">
      <AdminNav current="biz" />
      <div className="admin-head token"><h1>Cổng doanh nghiệp</h1>{tokenInput}<button onClick={load}>Tải lại</button></div>
      {error && <div className="error">{error}</div>}

      <h2>Yêu cầu quản lý hồ sơ</h2>
      <p className="muted small">
        Chỉ duyệt khi đã xác minh độc lập: gọi số điện thoại công khai của chủ thể hoặc cơ quan OCOP địa phương, đối chiếu mã số thuế / số quyết định với nguồn.
        Không dựa vào số điện thoại người yêu cầu tự cung cấp làm bằng chứng duy nhất.
      </p>
      <select value={status} onChange={(e) => setStatus(e.target.value)} style={{ width: 'auto' }}>
        <option value="">Tất cả</option>{Object.entries(CLAIM_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <table className="sync-grid">
        <thead><tr><th>Chủ thể</th><th>Người yêu cầu</th><th>Đối chiếu</th><th>Trạng thái</th><th /></tr></thead>
        <tbody>
          {claims.map((c) => (
            <tr key={c.id}>
              <td><strong>{c.entity_name}</strong><div className="muted tiny">{c.entity_id} · {c.province}{c.tax_id ? ` · MST nguồn: ${c.tax_id}` : ''}</div>
                {c.entity_public_phone && <div className="tiny">SĐT công khai theo nguồn: {c.entity_public_phone}</div>}
                {c.entity_source_url && <a className="tiny" href={c.entity_source_url} target="_blank" rel="noreferrer">nguồn</a>}
                {c.approved_for_entity > 0 && <div className="tiny">Đã có {c.approved_for_entity} tài khoản được duyệt</div>}</td>
              <td>{c.display_name ?? '—'}<div className="muted tiny">{c.email}{c.email_verified_at ? ' ✓' : ' (chưa xác minh)'}</div><div className="tiny">{c.role_title}</div></td>
              <td className="tiny">{c.evidence}<div>SĐT xác minh: {c.contact_phone ?? '—'}</div><div className="muted">{dt(c.created_at)}</div></td>
              <td>{CLAIM_LABEL[c.status]}{c.review_note && <div className="muted tiny">{c.review_note} — {c.reviewer}</div>}</td>
              <td>
                {c.status === 'pending' && <><button onClick={() => decide(c.id, 'approved')}>Duyệt</button> <button onClick={() => decide(c.id, 'rejected')}>Từ chối</button></>}
                {c.status === 'approved' && <button onClick={() => decide(c.id, 'revoked')}>Thu hồi</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Hồ sơ tự khai</h2>
      <p className="muted small">Vị trí tự khai chỉ lên bản đồ khi được duyệt. Kiểm tra điểm có khớp xã/tỉnh của chủ thể không; không duyệt nếu chỉ là tâm xã.</p>
      <table className="sync-grid">
        <thead><tr><th>Chủ thể</th><th>Vị trí tự khai</th><th>Công khai</th><th /></tr></thead>
        <tbody>
          {profiles.map((p) => (
            <tr key={p.entity_id}>
              <td><strong>{p.entity_name}</strong><div className="muted tiny">{p.province} · cập nhật {dt(p.updated_at)}</div>
                <div className="tiny">{(p.description?.vi ?? p.description?.en ?? '').slice(0, 160)}</div></td>
              <td>
                {p.location_lat != null ? (
                  <>
                    <a href={`https://www.openstreetmap.org/?mlat=${p.location_lat}&mlon=${p.location_lng}#map=17/${p.location_lat}/${p.location_lng}`} target="_blank" rel="noreferrer">{p.location_lat}, {p.location_lng}</a>
                    <div className="tiny">{p.location_status}{p.location_reviewed_by ? ` — ${p.location_reviewed_by}` : ''}{p.has_official_point ? ' · đã có toạ độ chính thức' : ''}</div>
                    {p.location_status === 'pending' && <><button onClick={() => act(() => bizAdminApi.patchProfile(token, p.entity_id, { location_status: 'approved' }))}>Duyệt vị trí</button> <button onClick={() => act(() => bizAdminApi.patchProfile(token, p.entity_id, { location_status: 'rejected' }))}>Từ chối</button></>}
                  </>
                ) : '—'}
              </td>
              <td>{p.hidden ? <span className="error">Đang ẩn: {p.hidden_reason}</span> : 'Hiển thị'}</td>
              <td>
                {p.hidden
                  ? <button onClick={() => act(() => bizAdminApi.patchProfile(token, p.entity_id, { hidden: false }))}>Hiện lại</button>
                  : <button onClick={() => { const r = window.prompt('Lý do ẩn (doanh nghiệp sẽ thấy):'); if (r) act(() => bizAdminApi.patchProfile(token, p.entity_id, { hidden: true, hidden_reason: r })); }}>Ẩn</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Tài khoản</h2>
      <table className="sync-grid">
        <thead><tr><th>Email</th><th>Tạo</th><th>Đăng nhập gần nhất</th><th>Hồ sơ quản lý</th><th>Trạng thái</th></tr></thead>
        <tbody>
          {accounts.map((a) => (
            <tr key={a.id}>
              <td>{a.email}<div className="muted tiny">{a.display_name}{a.email_verified_at ? '' : ' · chưa xác minh email'}</div></td>
              <td>{dt(a.created_at)}</td><td>{dt(a.last_login_at)}</td><td>{a.approved_claims}</td>
              <td>{a.status === 'active' ? 'Hoạt động' : 'Tạm khoá'}{' '}
                <button onClick={() => act(() => bizAdminApi.setAccount(token, a.id, a.status === 'active' ? 'suspended' : 'active'))}>{a.status === 'active' ? 'Khoá' : 'Mở khoá'}</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
