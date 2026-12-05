import { useEffect, useState } from 'react';
import { econAdmin, VERIFICATION_LABEL } from '../econApi';
import { AdminNav, useAdminToken } from './AdminNav';

const TYPE_LABEL: Record<string, string> = {
  duplicate_candidate: 'Nghi trùng', validation_warning: 'Cảnh báo dữ liệu', expired_certificate: 'Chứng nhận hết hạn',
  unverified: 'Chưa xác minh', user_report: 'Người dùng báo',
};
const TABLE_LABEL: Record<string, string> = {
  ocop_entities: 'Chủ thể OCOP', ocop_products: 'Sản phẩm OCOP', ocop_locations: 'Địa điểm OCOP',
  industrial_assets: 'KCN/CCN', industrial_boundaries: 'Ranh giới',
};

/** Trang quản trị dữ liệu kinh tế: /#/admin/econ */
export function EconAdminPage() {
  const [token, setToken, tokenInput] = useAdminToken();
  const [tab, setTab] = useState<'review' | 'import'>('review');
  const [type, setType] = useState('');
  const [items, setItems] = useState<any[]>([]);
  const [open, setOpen] = useState<Record<string, number>>({});
  const [batches, setBatches] = useState<any[]>([]);
  const [detail, setDetail] = useState<{ table: string; id: string; data: any } | null>(null);
  const [msg, setMsg] = useState<{ error?: string; info?: string }>({});
  const [reviewer, setReviewer] = useState(() => { try { return localStorage.getItem('vnmap.reviewer') ?? ''; } catch { return ''; } });

  const run = async (fn: () => Promise<unknown>, info?: string) => {
    try { await fn(); setMsg(info ? { info } : {}); } catch (e) { setMsg({ error: (e as Error).message }); }
  };
  const loadReview = () => run(async () => {
    const r = await econAdmin.review(token, type ? { type } : {});
    setItems(r.results); setOpen(r.open);
  });
  const loadBatches = () => run(async () => setBatches((await econAdmin.batches(token)).results));

  useEffect(() => { if (token) { loadReview(); loadBatches(); } }, [token, type]); // eslint-disable-line react-hooks/exhaustive-deps

  const resolve = (item: any, resolution: string, extra: Record<string, unknown> = {}) => run(async () => {
    const needNote = ['rejected', 'merged', 'kept_separate', 'reverify'].includes(resolution);
    const note = needNote ? window.prompt('Ghi chú / căn cứ (bắt buộc với thao tác này)') : window.prompt('Ghi chú / căn cứ (không bắt buộc)') ?? undefined;
    if (needNote && !note) return;
    await econAdmin.resolve(token, item.id, { resolution, note: note || undefined, ...extra });
    setItems((xs) => xs.filter((x) => x.id !== item.id));
  }, 'Đã xử lý');

  const openRecord = (table: string, id: string) => run(async () => setDetail({ table, id, data: await econAdmin.record(token, table, id) }));

  const upload = async (files: FileList | null) => {
    if (!files) return;
    for (const f of Array.from(files)) {
      await run(async () => {
        const r = await econAdmin.importCsv(token, f.name, await f.text());
        setMsg({ info: `${f.name}: lô #${r.batchId} — ${r.valid} hợp lệ, ${r.invalid} lỗi, ${r.withWarnings} cảnh báo. Kiểm tra rồi bấm "Xuất bản".` });
      });
    }
    loadBatches();
  };

  return (
    <div className="admin">
      <AdminNav current="econ" />
      <h1>Dữ liệu OCOP · KCN · CCN</h1>
      <div className="token">
        {tokenInput}
        <input placeholder="Tên người duyệt (ghi vào lịch sử)" value={reviewer}
          onChange={(e) => { setReviewer(e.target.value); try { localStorage.setItem('vnmap.reviewer', e.target.value); } catch { /* */ } }} />
        <button onClick={() => { setToken(token); loadReview(); loadBatches(); }}>Tải</button>
      </div>
      {msg.error && <div className="error">{msg.error}</div>}
      {msg.info && <div className="info">{msg.info}</div>}

      <div className="tabs">
        <button className={tab === 'review' ? 'active' : ''} onClick={() => setTab('review')}>
          Hàng đợi duyệt ({Object.values(open).reduce((a, b) => a + b, 0)})
        </button>
        <button className={tab === 'import' ? 'active' : ''} onClick={() => setTab('import')}>Nhập dữ liệu</button>
      </div>

      {tab === 'review' && (
        <>
          <div className="filters">
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">Tất cả loại</option>
              {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v} ({open[k] ?? 0})</option>)}
            </select>
          </div>
          <table>
            <thead><tr><th>#</th><th>Loại</th><th>Bản ghi</th><th>Lý do</th><th>Thao tác</th></tr></thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.id} className={`prio-${it.priority}`}>
                  <td>{it.id}</td>
                  <td>{TYPE_LABEL[it.item_type] ?? it.item_type}<div className="muted">{TABLE_LABEL[it.table_name]}</div></td>
                  <td>
                    <button className="link" onClick={() => openRecord(it.table_name, it.record_id)}>{it.record_label ?? it.record_id}</button>
                    <div className="muted">{it.record_id}</div>
                    {it.other_record_id && (
                      <>
                        <div>↔ <button className="link" onClick={() => openRecord(it.table_name, it.other_record_id)}>{it.other_label ?? it.other_record_id}</button></div>
                        <div className="muted">{it.other_record_id}</div>
                      </>
                    )}
                  </td>
                  <td>{it.reason}{it.details?.score !== undefined && <div className="muted">độ giống {it.details.score}</div>}</td>
                  <td className="actions">
                    {it.item_type === 'duplicate_candidate' ? (
                      <>
                        <button onClick={() => resolve(it, 'merged', { keep: it.record_id })}>Gộp vào {it.record_id}</button>
                        <button onClick={() => resolve(it, 'merged', { keep: it.other_record_id })}>Gộp vào {it.other_record_id}</button>
                        <button onClick={() => resolve(it, 'kept_separate')}>Khác nhau</button>
                      </>
                    ) : (
                      <>
                        <button className="primary" onClick={() => resolve(it, 'verified')}>Xác minh chính thức</button>
                        <button onClick={() => resolve(it, 'cross_checked')}>Đã đối chiếu</button>
                        <button onClick={() => resolve(it, 'rejected')}>Loại</button>
                        {it.item_type !== 'unverified' && <button onClick={() => resolve(it, 'dismissed')}>Bỏ qua</button>}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {items.length === 0 && <p className="muted">Không có mục nào đang chờ.</p>}
        </>
      )}

      {tab === 'import' && (
        <>
          <p className="muted">
            Chọn file CSV theo template (<code>ocop_entities.csv</code>, <code>industrial_parks.csv</code>…) hoặc template tiếng Việt
            (<code>ocop_chu_the.csv</code>, <code>kcn.csv</code>…). Dữ liệu vào vùng chờ, được kiểm tra; chỉ dòng hợp lệ được xuất bản.
            Nhập <code>sources_registry.csv</code> trước để đăng ký nguồn.
          </p>
          <input type="file" accept=".csv,text/csv" multiple onChange={(e) => upload(e.target.files)} />
          <table>
            <thead><tr><th>Lô</th><th>Loại</th><th>File</th><th>Dòng</th><th>Hợp lệ</th><th>Lỗi</th><th>Cảnh báo</th><th>Trạng thái</th><th /></tr></thead>
            <tbody>
              {batches.map((b) => (
                <tr key={b.id}>
                  <td>#{b.id}</td><td>{b.kind}</td><td>{b.file_name}<div className="muted">{b.imported_by} · {new Date(b.created_at).toLocaleString('vi-VN')}</div></td>
                  <td>{b.rows_total}</td><td>{b.rows_valid}</td><td className={b.rows_invalid ? 'bad' : ''}>{b.rows_invalid}</td><td>{b.rows_warning}</td>
                  <td>{b.status}</td>
                  <td className="actions">
                    <button onClick={() => run(async () => {
                      const r = await econAdmin.batch(token, b.id);
                      setDetail({ table: 'batch', id: String(b.id), data: r });
                    })}>Xem lỗi</button>
                    {b.status === 'staged' && (
                      <>
                        <button className="primary" onClick={() => run(async () => {
                          const r = await econAdmin.publish(token, b.id);
                          setMsg({ info: `Lô #${b.id}: +${r.inserted} mới, ${r.updated} cập nhật, ${r.heldForReview} giữ lại chờ duyệt, ${r.failed} lỗi, ${r.reviewItems} mục duyệt mới` });
                          loadBatches(); loadReview();
                        })}>Xuất bản</button>
                        <button onClick={() => run(async () => { await econAdmin.discard(token, b.id); loadBatches(); })}>Huỷ lô</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {detail && (
        <div className="dialog-backdrop" onClick={() => setDetail(null)}>
          <div className="dialog wide" onClick={(e) => e.stopPropagation()}>
            {detail.table === 'batch' ? <BatchDetail data={detail.data} /> : (
              <RecordDetail table={detail.table} data={detail.data} token={token}
                onSaved={() => openRecord(detail.table, detail.id)} onError={(e) => setMsg({ error: e })} />
            )}
            <button onClick={() => setDetail(null)}>Đóng</button>
          </div>
        </div>
      )}
    </div>
  );
}

function BatchDetail({ data }: { data: { batch: any; rows: any[] } }) {
  const issues = data.rows.filter((r) => r.errors.length || r.warnings.length);
  return (
    <>
      <h2>Lô #{data.batch.id} — {data.batch.file_name}</h2>
      <p className="muted">SHA-256 {data.batch.file_sha256.slice(0, 16)}… {data.batch.raw_path && `· bản gốc: ${data.batch.raw_path}`}</p>
      {issues.length === 0 && <p>Không có lỗi hay cảnh báo.</p>}
      <table>
        <thead><tr><th>Dòng</th><th>id</th><th>Trạng thái</th><th>Lỗi / cảnh báo</th></tr></thead>
        <tbody>
          {issues.map((r) => (
            <tr key={r.row_no}>
              <td>{r.row_no}</td><td>{r.record_id}</td><td>{r.status}</td>
              <td>
                {r.errors.map((e: any, i: number) => <div key={`e${i}`} className="bad">✗ {e.field}: {e.message}</div>)}
                {r.warnings.map((w: any, i: number) => <div key={`w${i}`} className="muted">! {w.field}: {w.message}</div>)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

const HIDDEN = new Set(['geometry', 'batch_id', 'updated_at']);

function RecordDetail({ table, data, token, onSaved, onError }: { table: string; data: any; token: string; onSaved: () => void; onError: (e: string) => void }) {
  const [field, setField] = useState('');
  const [value, setValue] = useState('');
  const r = data.record;
  const save = async () => {
    const note = window.prompt('Căn cứ sửa (nguồn, văn bản…)');
    if (!note) return;
    try {
      await econAdmin.correct(token, table, r.id, { [field]: value === '' ? null : value } /* máy chủ tự ép kiểu theo schema — giữ số 0 đầu của MST */, note);
      setField(''); setValue(''); onSaved();
    } catch (e) { onError((e as Error).message); }
  };
  return (
    <>
      <h2>{r.display_name ?? r.product_name ?? r.name ?? r.id} <small className="muted">{VERIFICATION_LABEL[r.verification_status]}</small></h2>
      <table className="kv">
        <tbody>
          {Object.entries(r).filter(([k]) => !HIDDEN.has(k)).map(([k, v]) => (
            <tr key={k}><th>{k}</th><td>{v === null ? <span className="muted">—</span> : typeof v === 'object' ? JSON.stringify(v) : String(v)}</td>
              <td><button className="link" onClick={() => { setField(k); setValue(v === null ? '' : String(v)); }}>sửa</button></td></tr>
          ))}
        </tbody>
      </table>
      {field && (
        <div className="token">
          <input value={field} readOnly />
          <input value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
          <button className="primary" onClick={save}>Lưu</button>
        </div>
      )}
      <h3>Lịch sử thay đổi</h3>
      <table>
        <thead><tr><th>Lúc</th><th>Ai</th><th>Thao tác</th><th>Thay đổi</th></tr></thead>
        <tbody>
          {data.audit.map((a: any) => (
            <tr key={a.id}>
              <td>{new Date(a.at).toLocaleString('vi-VN')}</td><td>{a.actor}</td><td>{a.action}{a.reason && <div className="muted">{a.reason}</div>}</td>
              <td><pre>{diff(a.old_row, a.new_row)}</pre></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function diff(a: any, b: any): string {
  if (!a) return 'tạo mới';
  if (!b) return 'xoá';
  return Object.keys(b).filter((k) => k !== 'updated_at' && JSON.stringify(a[k]) !== JSON.stringify(b[k]))
    .map((k) => `${k}: ${JSON.stringify(a[k])} → ${JSON.stringify(b[k])}`).join('\n');
}
