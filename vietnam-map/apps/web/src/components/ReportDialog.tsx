import { useState, type FormEvent } from 'react';
import type { Picked } from '../App';
import { api } from '../api';

type Kind = 'report_issue' | 'new_place' | 'edit_place' | 'close_place';

const CATEGORIES: Array<[string, string]> = [
  ['amenity', 'Quán ăn, tiện ích'], ['shop', 'Cửa hàng'], ['tourism', 'Du lịch, lưu trú'],
  ['historic', 'Di tích'], ['craft', 'Làng nghề, thủ công'], ['office', 'Doanh nghiệp, văn phòng'],
];

export function ReportDialog({ at, onClose }: { at: Picked; onClose: () => void }) {
  const hasPlace = Boolean(at.place);
  const [kind, setKind] = useState<Kind>(hasPlace ? 'edit_place' : 'report_issue');
  const [message, setMessage] = useState('');
  const [name, setName] = useState(at.place?.name ?? '');
  const [category, setCategory] = useState('amenity');
  const [phone, setPhone] = useState(at.place?.phone ?? '');
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setState('sending');
    const base = { lat: at.lat, lng: at.lng };
    const payload: Record<string, unknown> =
      kind === 'report_issue' ? { ...base, message }
      : kind === 'new_place' ? { ...base, name, category, phone: phone || undefined, note: message || undefined }
      : kind === 'edit_place' ? { placeId: at.place!.id, changes: diff(), note: message || undefined }
      : { placeId: at.place!.id, note: message };
    try {
      await api.contribute(kind, payload);
      setState('done');
    } catch (err) {
      setError((err as Error).message);
      setState('error');
    }
  };

  const diff = () => {
    const c: Record<string, string> = {};
    if (name && name !== at.place?.name) c.name = name;
    if (phone !== (at.place?.phone ?? '')) c.phone = phone;
    return c;
  };

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <form className="dialog" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>Góp ý cho bản đồ</h2>
        {state === 'done' ? (
          <>
            <p>Cảm ơn bạn! Góp ý sẽ được biên tập viên duyệt trước khi hiển thị.</p>
            <div className="actions"><button type="button" className="primary" onClick={onClose}>Đóng</button></div>
          </>
        ) : (
          <>
            <label>Loại góp ý
              <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
                <option value="report_issue">Báo lỗi bản đồ (đường, chỉ dẫn sai…)</option>
                {!hasPlace && <option value="new_place">Thêm địa điểm còn thiếu</option>}
                {hasPlace && <option value="edit_place">Sửa thông tin địa điểm</option>}
                {hasPlace && <option value="close_place">Địa điểm đã đóng cửa</option>}
              </select>
            </label>

            {(kind === 'new_place' || kind === 'edit_place') && (
              <>
                <label>Tên<input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} /></label>
                {kind === 'new_place' && (
                  <label>Loại
                    <select value={category} onChange={(e) => setCategory(e.target.value)}>
                      {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                )}
                <label>Điện thoại<input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" /></label>
              </>
            )}

            <label>{kind === 'report_issue' ? 'Mô tả lỗi' : 'Ghi chú (không bắt buộc)'}
              <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3}
                required={kind === 'report_issue' || kind === 'close_place'} minLength={kind === 'report_issue' ? 5 : 0} />
            </label>

            {state === 'error' && <div className="error">{error}</div>}
            <div className="actions">
              <button type="button" onClick={onClose}>Huỷ</button>
              <button type="submit" className="primary" disabled={state === 'sending'}>
                {state === 'sending' ? 'Đang gửi…' : 'Gửi góp ý'}
              </button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}
