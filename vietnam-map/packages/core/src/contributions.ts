// Đánh giá mức rủi ro của đóng góp để xếp hàng duyệt (Module F).
// Thấp: báo lỗi, ảnh → duyệt nhanh. Cao: thêm doanh nghiệp, đổi tên, báo đóng cửa → duyệt kỹ.

export type ContributionKind = 'report_issue' | 'new_place' | 'edit_place' | 'photo' | 'close_place';
export type Risk = 'low' | 'medium' | 'high';

export const CONTRIBUTION_KINDS: ContributionKind[] = ['report_issue', 'new_place', 'edit_place', 'photo', 'close_place'];

const HIGH_RISK_FIELDS = new Set(['name', 'category', 'location', 'tax_code']);
const BUSINESS_CATEGORIES = new Set(['office', 'shop', 'industrial', 'craft']);

export interface ContributionInput {
  kind: ContributionKind;
  payload: Record<string, unknown>;
  /** Số đóng góp đã được duyệt của người gửi — người uy tín được hạ một bậc rủi ro. */
  approvedCount?: number;
}

export function assessRisk({ kind, payload, approvedCount = 0 }: ContributionInput): Risk {
  let risk: Risk;
  switch (kind) {
    case 'report_issue':
    case 'photo':
      risk = 'low';
      break;
    case 'close_place':
      risk = 'high';
      break;
    case 'new_place':
      risk = BUSINESS_CATEGORIES.has(String(payload.category ?? '')) ? 'high' : 'medium';
      break;
    case 'edit_place': {
      const changes = (payload.changes ?? {}) as Record<string, unknown>;
      const fields = Object.keys(changes);
      risk = fields.some((f) => HIGH_RISK_FIELDS.has(f)) ? 'high' : 'medium';
      break;
    }
  }
  if (approvedCount >= 20 && risk !== 'low') risk = risk === 'high' ? 'medium' : 'low';
  return risk;
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

export function validateContribution(kind: unknown, payload: unknown): ValidationResult {
  const errors: string[] = [];
  if (!CONTRIBUTION_KINDS.includes(kind as ContributionKind)) errors.push('Loại đóng góp không hợp lệ');
  if (!payload || typeof payload !== 'object') {
    errors.push('Thiếu nội dung');
    return { ok: false, errors };
  }
  const p = payload as Record<string, unknown>;
  if (kind === 'new_place') {
    if (typeof p.name !== 'string' || p.name.trim().length < 2) errors.push('Tên địa điểm quá ngắn');
    if (typeof p.lat !== 'number' || typeof p.lng !== 'number') errors.push('Thiếu toạ độ');
  }
  if (kind === 'report_issue' && (typeof p.message !== 'string' || p.message.trim().length < 5)) {
    errors.push('Mô tả lỗi quá ngắn');
  }
  if ((kind === 'edit_place' || kind === 'close_place' || kind === 'photo') && typeof p.placeId !== 'number') {
    errors.push('Thiếu placeId');
  }
  if (JSON.stringify(p).length > 10_000) errors.push('Nội dung quá dài');
  return { ok: errors.length === 0, errors };
}
