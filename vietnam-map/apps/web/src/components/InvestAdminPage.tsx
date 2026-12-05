import { useEffect, useState } from 'react';
import { investAdmin } from '../econApi';
import { AdminNav, useAdminToken } from './AdminNav';

const STATUS_LABEL: Record<string, string> = { new: 'Mới', forwarded: 'Đã chuyển địa phương', answered: 'Đã phản hồi', closed: 'Đóng', spam: 'Rác' };
const SYNC_LABEL: Record<string, string> = {
  ok: 'Thành công', unchanged: 'Không đổi', staged_only: 'Chỉ staging (nguồn chưa cho phép công khai)', blocked: 'Bị chặn (rào cản truy cập)',
  failed: 'Lỗi', running: 'Đang chạy',
};
const dt = (s?: string | null) => (s ? new Date(s).toLocaleString('vi-VN') : '—');

/** Quản trị: yêu cầu của nhà đầu tư và trạng thái đồng bộ nguồn quốc gia. */
export function InvestAdminPage() {
  const [token, , tokenInput] = useAdminToken();
  const [inq, setInq] = useState<any[]>([]);
  const [status, setStatus] = useState('new');
  const [sync, setSync] = useState<{ adapters: any[]; runs: any[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    if (!token) return;
    setError(null);
    investAdmin.inquiries(token, status).then((r) => setInq(r.results)).catch((e) => setError(e.message));
    investAdmin.sync(token).then(setSync).catch((e) => setError(e.message));
  };
  useEffect(load, [token, status]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = async (id: number, body: Record<string, string>) => { await investAdmin.update(token, id, body); load(); };
  const remove = async (id: number) => {
    if (!window.confirm('Xoá vĩnh viễn yêu cầu này (theo yêu cầu xoá dữ liệu của người gửi)?')) return;
    await investAdmin.remove(token, id); load();
  };
  const run = async (adapter: string, dry: boolean) => { await investAdmin.runSync(token, adapter, dry); setTimeout(load, 1500); };

  return (
    <div className="admin">
      <AdminNav current="invest" />
      <div className="admin-head token"><h1>Nhà đầu tư · Đồng bộ nguồn</h1>{tokenInput}<button onClick={load}>Tải lại</button></div>
      {error && <div className="error">{error}</div>}

      <h2>Đồng bộ nguồn quốc gia</h2>
      <p className="muted small">Worker chạy mỗi giờ và chỉ gọi adapter đã đến hạn. Nguồn chưa có văn bản cho phép chỉ được nạp vào staging.</p>
      <table className="sync-grid">
        <thead><tr><th>Adapter</th><th>Chu kỳ</th><th>Lần gần nhất</th><th>Thành công gần nhất</th><th>Giấy phép nguồn</th><th /></tr></thead>
        <tbody>
          {sync?.adapters.map((a) => (
            <tr key={a.adapter}>
              <td><strong>{a.adapter}</strong><div className="muted tiny">{a.title}</div></td>
              <td>{a.interval_hours} giờ</td>
              <td>{SYNC_LABEL[a.last_status] ?? a.last_status ?? 'Chưa chạy'}{a.consecutive_failures > 0 && ` · lỗi liên tiếp ${a.consecutive_failures}`}
                {a.last_run?.message && <div className="muted tiny">{a.last_run.message}</div>}</td>
              <td>{dt(a.last_success_at)}</td>
              <td>{a.source_id ? <>{a.license_status}{!a.redistribution_allowed && <div className="error tiny">Chưa được công khai lại</div>}</> : '—'}</td>
              <td><button onClick={() => run(a.adapter, true)}>Chạy thử</button> <button onClick={() => run(a.adapter, false)}>Chạy</button></td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Yêu cầu kết nối của nhà đầu tư</h2>
      <div className="filters">
        {Object.entries(STATUS_LABEL).map(([k, v]) => <button key={k} className={status === k ? 'primary' : ''} onClick={() => setStatus(k)}>{v}</button>)}
      </div>
      <table className="sync-grid">
        <thead><tr><th>Ngày</th><th>Phiên bản</th><th>Gửi tới</th><th>Nhà đầu tư</th><th>Nội dung</th><th>Xử lý</th></tr></thead>
        <tbody>
          {inq.map((r) => (
            <tr key={r.id}>
              <td>{dt(r.created_at)}<div className="muted tiny">lưu đến {dt(r.retention_until)}</div></td>
              <td>{r.edition} / {r.lang}</td>
              <td>{r.target_name ?? r.target_id}<div className="muted tiny">{r.target_type}</div></td>
              <td>{r.organization ?? '—'} {r.investor_country && `(${r.investor_country})`}<div className="tiny"><a href={`mailto:${r.contact_email}`}>{r.contact_email}</a>{r.contact_name && ` · ${r.contact_name}`}</div></td>
              <td className="msg">{r.sector && <div className="muted tiny">{r.sector}{r.land_need_ha && ` · ${r.land_need_ha} ha`}{r.timeline && ` · ${r.timeline}`}</div>}{r.message}
                {r.admin_note && <div className="muted tiny">Ghi chú: {r.admin_note}</div>}</td>
              <td>
                <select value={r.status} onChange={(e) => update(r.id, { status: e.target.value })}>
                  {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <button onClick={() => { const to = window.prompt('Chuyển tới cơ quan/đơn vị nào?', r.forwarded_to ?? ''); if (to) update(r.id, { status: 'forwarded', forwarded_to: to }); }}>Chuyển tiếp</button>
                <button onClick={() => remove(r.id)}>Xoá</button>
                {r.forwarded_to && <div className="muted tiny">→ {r.forwarded_to}</div>}
              </td>
            </tr>
          ))}
          {inq.length === 0 && <tr><td colSpan={6} className="muted">Không có yêu cầu.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
