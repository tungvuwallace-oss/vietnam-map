// Client cho API lớp kinh tế (/api/map/*) và quản trị dữ liệu (/admin/econ/*).

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:3001';

export interface Provenance {
  verification_status: 'official_verified' | 'cross_checked' | 'unverified' | 'rejected';
  source_id: string;
  source_url: string;
  source_title?: string | null;
  collected_at: string;
  last_verified_at?: string | null;
  verification_notes?: string | null;
}

export interface SourceInfo {
  source_id: string;
  source_owner: string;
  source_name: string;
  source_url: string;
  source_type?: string | null;
  license_or_terms?: string | null;
}

export type EconFeatureKind = 'ocop' | 'industrial';

async function get<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API}${path}`, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Lỗi ${res.status}`);
  return body as T;
}

export const econApi = {
  url: (path: string) => `${API}${path}`,
  ocopEntity: (id: string) => get<any>(`/api/map/ocop/entities/${encodeURIComponent(id)}`),
  industrial: (id: string, lang?: string) => get<any>(`/api/map/industrial/${encodeURIComponent(id)}${lang ? `?lang=${lang}` : ''}`),
  search: (q: string, signal?: AbortSignal) => get<{ results: any[] }>(`/api/map/search?q=${encodeURIComponent(q)}&limit=8`, { signal }),
  coverage: () => get<any>('/api/map/coverage'),
};

function auth(token: string, extra: Record<string, string> = {}) {
  const reviewer = (() => { try { return localStorage.getItem('vnmap.reviewer') ?? ''; } catch { return ''; } })();
  return { authorization: `Bearer ${token}`, ...(reviewer ? { 'x-reviewer': reviewer } : {}), ...extra };
}

export const econAdmin = {
  review: (token: string, params: Record<string, string> = {}) =>
    get<{ results: any[]; open: Record<string, number> }>(`/admin/econ/review?${new URLSearchParams(params)}`, { headers: auth(token) }),
  resolve: (token: string, id: number, body: { resolution: string; note?: string; keep?: string; changes?: Record<string, unknown> }) =>
    get<{ ok: true }>(`/admin/econ/review/${id}/resolve`, { method: 'POST', headers: auth(token, { 'content-type': 'application/json' }), body: JSON.stringify(body) }),
  record: (token: string, table: string, id: string) =>
    get<{ record: any; audit: any[]; reviews: any[] }>(`/admin/econ/records/${table}/${encodeURIComponent(id)}`, { headers: auth(token) }),
  correct: (token: string, table: string, id: string, changes: Record<string, unknown>, note?: string) =>
    get<{ record: any }>(`/admin/econ/records/${table}/${encodeURIComponent(id)}`, {
      method: 'PATCH', headers: auth(token, { 'content-type': 'application/json' }), body: JSON.stringify({ changes, note }),
    }),
  batches: (token: string) => get<{ results: any[] }>('/admin/econ/batches', { headers: auth(token) }),
  batch: (token: string, id: number) => get<{ batch: any; rows: any[] }>(`/admin/econ/batches/${id}`, { headers: auth(token) }),
  importCsv: (token: string, fileName: string, text: string) =>
    get<any>(`/admin/econ/import?file=${encodeURIComponent(fileName)}`, { method: 'POST', headers: auth(token, { 'content-type': 'text/csv' }), body: text }),
  publish: (token: string, id: number) => get<any>(`/admin/econ/batches/${id}/publish`, { method: 'POST', headers: auth(token) }),
  discard: (token: string, id: number) => get<any>(`/admin/econ/batches/${id}/discard`, { method: 'POST', headers: auth(token) }),
};

export const VERIFICATION_LABEL: Record<string, string> = {
  official_verified: 'Xác minh chính thức', cross_checked: 'Đã đối chiếu', unverified: 'Chưa xác minh', rejected: 'Đã loại',
};
export const DISPLAY_LABEL: Record<string, string> = {
  operating: 'Đang hoạt động', partially_operating: 'Hoạt động một phần', under_construction: 'Đang xây dựng hạ tầng',
  established: 'Đã thành lập', planned: 'Quy hoạch (chưa thành lập)', inactive: 'Tạm dừng / chấm dứt', unknown: 'Chưa rõ trạng thái',
};
export const CERT_LABEL: Record<string, string> = { valid: 'Còn hiệu lực', expired: 'Hết hạn', revoked: 'Bị thu hồi', unknown: 'Chưa rõ' };
export const ENTITY_TYPE_LABEL: Record<string, string> = {
  enterprise: 'Doanh nghiệp', cooperative: 'Hợp tác xã', cooperative_group: 'Tổ hợp tác', household_business: 'Hộ kinh doanh',
  production_establishment: 'Cơ sở sản xuất', other: 'Khác',
};
export const SUBTYPE_LABEL: Record<string, string> = {
  industrial_park: 'Khu công nghiệp', export_processing_zone: 'Khu chế xuất', high_tech_park: 'Khu công nghệ cao', economic_zone: 'Khu kinh tế',
  general: 'CCN đa ngành', craft_village: 'CCN làng nghề', agro_processing: 'CCN chế biến nông sản', supporting_industry: 'CCN công nghiệp hỗ trợ',
  specialized: 'CCN chuyên ngành', other: 'Khác',
};
export const BOUNDARY_LABEL: Record<string, string> = { planned_boundary: 'Ranh giới quy hoạch', actual_boundary: 'Ranh giới thực tế', unknown: 'Ranh giới (chưa rõ loại)' };
export const LEGAL_LABEL: Record<string, string> = {
  planned: 'Quy hoạch', established: 'Đã thành lập', expanded: 'Đã mở rộng', terminated: 'Đã chấm dứt', unknown: 'Chưa rõ',
};
export const OPERATING_LABEL: Record<string, string> = {
  operating: 'Đang hoạt động', under_construction: 'Đang xây dựng hạ tầng', partially_operating: 'Hoạt động một phần',
  not_started: 'Chưa triển khai', suspended: 'Tạm dừng', unknown: 'Chưa rõ',
};

// ───────────── Nhà đầu tư (4 phiên bản) ─────────────

export interface InvestIndicator {
  indicator_code: string; indicator_name: string; value: number; unit: string | null; as_of: string; period: string | null;
  source_id: string; source_url: string;
}
export interface InvestProvince {
  id: string; name: string; name_local: string; name_local_lang: string; name_local_source: string | null;
  industrial_parks: number | null; industrial_clusters: number | null; ocop_entities: number | null; indicators: InvestIndicator[];
}
export interface Attribution { source_id: string; source_name: string; source_owner: string; source_url: string; attribution: string | null; license_status: string; last_accessed_at: string | null }

export class InquiryError extends Error {
  constructor(message: string, public readonly fields: Record<string, string> = {}) { super(message); }
}

export interface OcopProductRow {
  id: string; product_name: string; product_group: string | null; sector_code: string | null; star_rating: number | null;
  public_status: string; valid_until: string | null; verification_status: string; source_id: string; source_url: string;
  entity_id: string; entity_name: string; entity_type: string; has_point: boolean;
  /** Phần doanh nghiệp tự cung cấp (đa ngữ). */
  profile_description?: Partial<Record<string, string>> | null; entity_seeking?: string[] | null;
}

/** Chỉ số vĩ mô quốc gia (World Bank WDI) — giá trị năm mới nhất và chuỗi tối đa 6 năm. */
export interface NationalMacro {
  indicator_code: string; indicator_name: string; unit: string | null; period: string; value: number;
  source_id: string; source_url: string; series: Array<{ period: string; value: number }>;
}

/** Thống kê theo địa giới cũ (Cục Thống kê): mỗi tỉnh cũ hợp thành giữ riêng giá trị. */
export interface LegacyStat {
  indicator_code: string; indicator_name: string; unit: string | null; year: number; period_label: string; data_status: 'official' | 'preliminary' | 'estimate';
  source_id: string; source_url: string; source_updated: string | null; parts: Array<{ legacy_area: string; value: number }>;
}

export const investApi = {
  provinces: (edition: string, lang: string) =>
    get<{ results: InvestProvince[]; national: NationalMacro[]; sources: Attribution[] }>(`/api/invest/provinces?edition=${edition}&lang=${lang}`),
  province: (id: string, edition: string, lang: string) =>
    get<{ province: InvestProvince & { merger_note?: string | null }; indicators: Array<InvestIndicator & { collected_at: string }>; industrial: any[]; ocop_products: OcopProductRow[]; ocop_sectors: Record<string, { products: number; entities: number }>; legacy_stats?: LegacyStat[]; sources: Attribution[] }>(
      `/api/invest/provinces/${encodeURIComponent(id)}?edition=${edition}&lang=${lang}`),
  inquire: async (body: Record<string, unknown>) => {
    const res = await fetch(`${API}/api/invest/inquiries`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new InquiryError(j.error ?? `HTTP ${res.status}`, j.fields ?? {});
    return j as { ok: true; id: number };
  },
};

export const investAdmin = {
  inquiries: (token: string, status = '') => get<{ results: any[] }>(`/admin/invest/inquiries${status ? `?status=${status}` : ''}`, { headers: auth(token) }),
  update: (token: string, id: number, body: { status?: string; forwarded_to?: string; admin_note?: string }) =>
    get<any>(`/admin/invest/inquiries/${id}`, { method: 'PATCH', headers: auth(token, { 'content-type': 'application/json' }), body: JSON.stringify(body) }),
  remove: async (token: string, id: number) => {
    const res = await fetch(`${API}/admin/invest/inquiries/${id}`, { method: 'DELETE', headers: auth(token) });
    if (!res.ok) throw new Error(`Lỗi ${res.status}`);
  },
  sync: (token: string) => get<{ adapters: any[]; runs: any[] }>('/admin/sync', { headers: auth(token) }),
  runSync: (token: string, adapter: string, dryRun = false) =>
    get<any>(`/admin/sync/${adapter}${dryRun ? '?dry_run=true' : ''}`, { method: 'POST', headers: auth(token) }),
};
