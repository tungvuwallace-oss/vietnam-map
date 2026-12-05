// Lớp dữ liệu kinh tế địa phương: chủ thể/sản phẩm/địa điểm OCOP, khu công nghiệp (KCN), cụm công nghiệp (CCN).
// Dùng chung cho API (nhập, kiểm tra, xuất bản), web (hiển thị trạng thái) và test.
//
// Nguyên tắc (xem vietnam_map_local_economic_data_starter/CLAUDE.md):
// - Không bịa dữ liệu; mọi bản ghi phải có nguồn (source_id, source_url, collected_at).
// - Trạng thái pháp lý, trạng thái hoạt động và trạng thái xác minh là ba trường khác nhau.
// - KCN/CCN "quy hoạch" không bao giờ hiển thị như đang hoạt động.
// - Không suy toạ độ chính xác từ địa chỉ cấp xã: chỉ toạ độ đủ chính xác mới lên lớp điểm.

import { inVietnam } from './routing.ts';
import { removeDiacritics } from './vn-text.ts';

// ───────────────────────── Danh mục giá trị ─────────────────────────

export const VERIFICATION_STATUSES = ['official_verified', 'cross_checked', 'unverified', 'rejected'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const ENTITY_TYPES = ['enterprise', 'cooperative', 'cooperative_group', 'household_business', 'production_establishment', 'other'] as const;
export const RECORD_STATUSES = ['active', 'inactive', 'unknown'] as const;
export const CERTIFICATION_STATUSES = ['valid', 'expired', 'revoked', 'unknown'] as const;
export type CertificationStatus = (typeof CERTIFICATION_STATUSES)[number];
export const LOCATION_TYPES = ['production_site', 'store', 'showroom', 'office', 'experience_site', 'other'] as const;
export const GEOCODE_PRECISIONS = ['rooftop', 'parcel', 'street', 'commune_centroid', 'district_centroid', 'unknown'] as const;
export type GeocodePrecision = (typeof GEOCODE_PRECISIONS)[number];

export const PARK_TYPES = ['industrial_park', 'export_processing_zone', 'high_tech_park', 'economic_zone', 'other'] as const;
export const CLUSTER_TYPES = ['general', 'craft_village', 'agro_processing', 'supporting_industry', 'specialized', 'other'] as const;
export const LEGAL_STATUSES = ['planned', 'established', 'expanded', 'terminated', 'unknown'] as const;
export type LegalStatus = (typeof LEGAL_STATUSES)[number];
export const OPERATING_STATUSES = ['operating', 'under_construction', 'partially_operating', 'not_started', 'suspended', 'unknown'] as const;
export type OperatingStatus = (typeof OPERATING_STATUSES)[number];
export const BOUNDARY_TYPES = ['planned_boundary', 'actual_boundary', 'unknown'] as const;
export const GEOMETRY_FORMATS = ['geojson', 'wkt'] as const;

/** Toạ độ đủ chính xác để vẽ một điểm cho cơ sở cụ thể. Tâm xã/huyện thì không. */
export const PUBLISHABLE_PRECISIONS: ReadonlySet<GeocodePrecision> = new Set(['rooftop', 'parcel', 'street']);

// ───────────────────────── Định nghĩa từng loại bản ghi ─────────────────────────

export type EconKind =
  | 'sources_registry'
  | 'ocop_entities'
  | 'ocop_products'
  | 'ocop_locations'
  | 'industrial_parks'
  | 'industrial_clusters'
  | 'industrial_boundaries';

export const ECON_KINDS: EconKind[] = [
  'sources_registry', 'ocop_entities', 'ocop_products', 'ocop_locations',
  'industrial_parks', 'industrial_clusters', 'industrial_boundaries',
];

type FieldType = 'text' | 'enum' | 'number' | 'int' | 'date' | 'datetime' | 'bool' | 'url';

interface FieldSpec {
  type: FieldType;
  required?: boolean;
  values?: readonly string[];
  min?: number;
  max?: number;
}

const PROVENANCE: Record<string, FieldSpec> = {
  verification_status: { type: 'enum', values: VERIFICATION_STATUSES, required: true },
  source_id: { type: 'text', required: true },
  source_url: { type: 'url', required: true },
  source_title: { type: 'text' },
  collected_at: { type: 'datetime', required: true },
  last_verified_at: { type: 'datetime' },
  verification_notes: { type: 'text' },
};

const ADMIN: Record<string, FieldSpec> = {
  province_name_current: { type: 'text' },
  province_code: { type: 'text' },
  commune_name_current: { type: 'text' },
  commune_code: { type: 'text' },
};

const POINT: Record<string, FieldSpec> = {
  latitude: { type: 'number', min: -90, max: 90 },
  longitude: { type: 'number', min: -180, max: 180 },
};

const INDUSTRIAL_COMMON: Record<string, FieldSpec> = {
  id: { type: 'text', required: true },
  name: { type: 'text', required: true },
  ...ADMIN,
  address_source: { type: 'text' },
  ...POINT,
  legal_status: { type: 'enum', values: LEGAL_STATUSES, required: true },
  operating_status: { type: 'enum', values: OPERATING_STATUSES, required: true },
  area_ha_planned: { type: 'number', min: 0 },
  area_ha_established: { type: 'number', min: 0 },
  area_ha_operating: { type: 'number', min: 0 },
  occupancy_rate_pct: { type: 'number', min: 0, max: 100 },
  occupancy_as_of: { type: 'date' },
  infrastructure_developer: { type: 'text' },
  decision_date: { type: 'date' },
  boundary_type: { type: 'enum', values: BOUNDARY_TYPES },
  website: { type: 'url' },
  ...PROVENANCE,
};

export const ECON_SCHEMAS: Record<EconKind, Record<string, FieldSpec>> = {
  sources_registry: {
    source_id: { type: 'text', required: true },
    source_owner: { type: 'text', required: true },
    source_name: { type: 'text', required: true },
    source_url: { type: 'url', required: true },
    source_type: { type: 'text' },
    format_available: { type: 'text' },
    license_or_terms: { type: 'text' },
    access_method: { type: 'text' },
    update_frequency: { type: 'text' },
    last_accessed_at: { type: 'datetime' },
    coverage: { type: 'text' },
    reliability_tier: { type: 'text' },
    notes: { type: 'text' },
  },
  ocop_entities: {
    id: { type: 'text', required: true },
    entity_type: { type: 'enum', values: ENTITY_TYPES, required: true },
    legal_name: { type: 'text' },
    display_name: { type: 'text', required: true },
    tax_id: { type: 'text' },
    address_source: { type: 'text' },
    address_current: { type: 'text' },
    ...ADMIN,
    ...POINT,
    geocode_precision: { type: 'enum', values: GEOCODE_PRECISIONS },
    website: { type: 'url' },
    public_phone: { type: 'text' },
    record_status: { type: 'enum', values: RECORD_STATUSES },
    source_document_number: { type: 'text' },
    source_published_at: { type: 'date' },
    ...PROVENANCE,
  },
  ocop_products: {
    id: { type: 'text', required: true },
    entity_id: { type: 'text', required: true },
    product_name: { type: 'text', required: true },
    product_group: { type: 'text' },
    product_description: { type: 'text' },
    star_rating: { type: 'int', min: 3, max: 5 },
    recognition_decision_no: { type: 'text' },
    recognition_date: { type: 'date' },
    valid_until: { type: 'date' },
    certification_status: { type: 'enum', values: CERTIFICATION_STATUSES, required: true },
    product_image_url: { type: 'url' },
    source_document_number: { type: 'text' },
    source_published_at: { type: 'date' },
    ...PROVENANCE,
  },
  ocop_locations: {
    id: { type: 'text', required: true },
    entity_id: { type: 'text', required: true },
    location_type: { type: 'enum', values: LOCATION_TYPES, required: true },
    name: { type: 'text' },
    address_source: { type: 'text' },
    address_current: { type: 'text' },
    ...ADMIN,
    ...POINT,
    geocode_precision: { type: 'enum', values: GEOCODE_PRECISIONS },
    is_publicly_visitible: { type: 'bool' },
    record_status: { type: 'enum', values: RECORD_STATUSES },
    ...PROVENANCE,
  },
  industrial_parks: {
    ...INDUSTRIAL_COMMON,
    park_type: { type: 'enum', values: PARK_TYPES, required: true },
    investment_decision_no: { type: 'text' },
  },
  industrial_clusters: {
    ...INDUSTRIAL_COMMON,
    cluster_type: { type: 'enum', values: CLUSTER_TYPES, required: true },
    establishment_decision_no: { type: 'text' },
  },
  industrial_boundaries: {
    id: { type: 'text', required: true },
    asset_type: { type: 'enum', values: ['industrial_park', 'industrial_cluster'], required: true },
    asset_id: { type: 'text', required: true },
    boundary_type: { type: 'enum', values: BOUNDARY_TYPES, required: true },
    geometry_format: { type: 'enum', values: GEOMETRY_FORMATS, required: true },
    geometry: { type: 'text', required: true },
    srid: { type: 'int', required: true, min: 4326, max: 4326 },
    source_document_number: { type: 'text' },
    notes: { type: 'text' },
    ...PROVENANCE,
  },
};

// ───────────────────────── Kiểm tra bản ghi ─────────────────────────

export interface Issue {
  field: string;
  message: string;
}

export interface RecordValidation {
  ok: boolean;
  /** Lỗi: bản ghi không được xuất bản. */
  errors: Issue[];
  /** Cảnh báo: được nhập nhưng phải vào hàng đợi duyệt. */
  warnings: Issue[];
  /** Giá trị đã chuẩn hoá (chuỗi rỗng → null, số/ngày/bool đã ép kiểu). */
  value: Record<string, string | number | boolean | null>;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

function parseDate(s: string, withTime: boolean): Date | null {
  if (!(withTime ? ISO_DATETIME : ISO_DATE).test(s)) return null;
  const d = new Date(s.length === 10 ? `${s}T00:00:00Z` : s);
  if (Number.isNaN(d.getTime())) return null;
  // Chặn ngày không tồn tại kiểu 2026-02-30 (Date tự cuộn sang tháng sau).
  if (d.toISOString().slice(0, 10) !== s.slice(0, 10) && s.length === 10) return null;
  return d;
}

/** Ép một giá trị CSV (chuỗi) theo kiểu trường; trả về lỗi nếu không ép được. */
function coerce(spec: FieldSpec, raw: string): { value: string | number | boolean | null; error?: string } {
  const s = raw.trim();
  if (s === '') return { value: null };
  switch (spec.type) {
    case 'text':
      return { value: s };
    case 'enum':
      return spec.values!.includes(s) ? { value: s } : { value: null, error: `giá trị "${s}" không thuộc [${spec.values!.join(', ')}]` };
    case 'url':
      try {
        const u = new URL(s);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return { value: null, error: 'URL phải là http/https' };
        return { value: s };
      } catch {
        return { value: null, error: `URL không hợp lệ: "${s}"` };
      }
    case 'number':
    case 'int': {
      const n = Number(s.replace(',', '.'));
      if (!Number.isFinite(n)) return { value: null, error: `không phải số: "${s}"` };
      if (spec.type === 'int' && !Number.isInteger(n)) return { value: null, error: `phải là số nguyên: "${s}"` };
      if (spec.min !== undefined && n < spec.min) return { value: null, error: `nhỏ hơn ${spec.min}` };
      if (spec.max !== undefined && n > spec.max) return { value: null, error: `lớn hơn ${spec.max}` };
      return { value: n };
    }
    case 'date':
      return parseDate(s, false) ? { value: s } : { value: null, error: `ngày phải dạng YYYY-MM-DD: "${s}"` };
    case 'datetime':
      return parseDate(s, true) ? { value: s } : { value: null, error: `thời điểm phải dạng ISO 8601: "${s}"` };
    case 'bool': {
      const l = s.toLowerCase();
      if (['true', '1', 'yes', 'có', 'co'].includes(l)) return { value: true };
      if (['false', '0', 'no', 'không', 'khong'].includes(l)) return { value: false };
      if (['unknown', 'không rõ'].includes(l)) return { value: null };
      return { value: null, error: `phải là true/false/unknown: "${s}"` };
    }
  }
}

export interface ValidateOptions {
  /** Ngày tham chiếu (mặc định hôm nay) — dùng kiểm tra ngày trong tương lai, chứng nhận hết hạn. */
  today?: Date;
  /** Danh sách source_id đã có trong danh mục nguồn; nếu truyền vào sẽ kiểm tra khoá ngoại. */
  knownSources?: ReadonlySet<string>;
}

/** Kiểm tra cấu trúc + quy tắc nghiệp vụ của một dòng CSV. Không thay cho việc xác minh sự thật. */
export function validateEconRecord(kind: EconKind, row: Record<string, string | undefined>, opts: ValidateOptions = {}): RecordValidation {
  const schema = ECON_SCHEMAS[kind];
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const value: RecordValidation['value'] = {};
  const today = opts.today ?? new Date();

  for (const [field, spec] of Object.entries(schema)) {
    const raw = row[field] ?? '';
    const r = coerce(spec, raw);
    if (r.error) errors.push({ field, message: r.error });
    value[field] = r.value;
    if (spec.required && r.value === null && !r.error) errors.push({ field, message: 'bắt buộc nhưng đang trống' });
  }

  const v = value as Record<string, any>;
  const err = (field: string, message: string) => errors.push({ field, message });
  const warn = (field: string, message: string) => warnings.push({ field, message });

  // Nguồn
  if (kind !== 'sources_registry' && v.source_id && opts.knownSources && !opts.knownSources.has(v.source_id)) {
    err('source_id', `chưa có "${v.source_id}" trong danh mục nguồn (sources_registry)`);
  }
  for (const f of ['collected_at', 'last_verified_at', 'source_published_at', 'decision_date', 'recognition_date', 'occupancy_as_of']) {
    if (v[f] && new Date(v[f].length === 10 ? `${v[f]}T00:00:00Z` : v[f]) > new Date(today.getTime() + 86_400_000)) {
      err(f, 'ngày nằm trong tương lai');
    }
  }
  if (v.collected_at && v.last_verified_at && new Date(v.last_verified_at) < new Date(v.collected_at)) {
    warn('last_verified_at', 'ngày xác minh sớm hơn ngày thu thập');
  }

  // Toạ độ
  if ('latitude' in schema) {
    const hasLat = v.latitude !== null, hasLng = v.longitude !== null;
    if (hasLat !== hasLng) err(hasLat ? 'longitude' : 'latitude', 'phải có đủ cả vĩ độ và kinh độ');
    if (hasLat && hasLng) {
      if (!inVietnam({ lat: v.latitude, lng: v.longitude })) {
        // Lỗi hay gặp: đảo vĩ độ ↔ kinh độ.
        const swapped = inVietnam({ lat: v.longitude, lng: v.latitude });
        err('latitude', swapped ? 'toạ độ nằm ngoài Việt Nam — có vẻ bị đảo vĩ độ/kinh độ' : 'toạ độ nằm ngoài Việt Nam');
      }
      if ('geocode_precision' in schema && !v.geocode_precision) {
        warn('geocode_precision', 'có toạ độ nhưng không ghi độ chính xác — sẽ không lên lớp điểm');
      }
    }
  }

  // Theo loại
  if (kind === 'ocop_products') {
    if (v.recognition_date && v.valid_until && v.valid_until < v.recognition_date) err('valid_until', 'ngày hết hạn trước ngày công nhận');
    if (v.certification_status === 'valid' && v.valid_until && v.valid_until < isoDay(today)) {
      warn('certification_status', `ghi "valid" nhưng đã hết hạn từ ${v.valid_until} — sẽ hiển thị là hết hạn`);
    }
    if (v.certification_status === 'valid' && !v.recognition_decision_no) {
      warn('recognition_decision_no', 'chứng nhận "valid" nhưng thiếu số quyết định công nhận');
    }
    if (v.star_rating === null && v.certification_status === 'valid') warn('star_rating', 'chưa có hạng sao');
  }

  if (kind === 'industrial_parks' || kind === 'industrial_clusters') {
    if (v.occupancy_rate_pct !== null && !v.occupancy_as_of) err('occupancy_as_of', 'tỷ lệ lấp đầy phải kèm ngày số liệu');
    if (v.area_ha_established !== null && v.area_ha_planned !== null && v.area_ha_established > v.area_ha_planned) {
      warn('area_ha_established', 'diện tích thành lập lớn hơn diện tích quy hoạch');
    }
    if (v.area_ha_operating !== null && v.area_ha_established !== null && v.area_ha_operating > v.area_ha_established) {
      warn('area_ha_operating', 'diện tích đang hoạt động lớn hơn diện tích thành lập');
    }
    const status = checkIndustrialStatus(v.legal_status, v.operating_status);
    if (status) err('operating_status', status);
    const decisionField = kind === 'industrial_parks' ? 'investment_decision_no' : 'establishment_decision_no';
    if (v.legal_status && v.legal_status !== 'planned' && v.legal_status !== 'unknown' && !v[decisionField]) {
      warn(decisionField, `trạng thái "${v.legal_status}" nhưng thiếu số quyết định`);
    }
  }

  if (kind === 'industrial_boundaries' && v.geometry && v.geometry_format) {
    const g = checkGeometryText(v.geometry_format, v.geometry);
    if (g) err('geometry', g);
  }

  if (kind === 'ocop_entities' && v.tax_id && !/^\d{10}(-\d{3})?$/.test(v.tax_id)) {
    err('tax_id', 'mã số thuế phải gồm 10 chữ số (hoặc 10-3 cho chi nhánh)');
  }

  if (v.verification_status === 'official_verified' && 'source_document_number' in schema && !v.source_document_number && kind !== 'ocop_products') {
    warn('source_document_number', '"official_verified" nên có số văn bản nguồn');
  }

  return { ok: errors.length === 0, errors, warnings, value };
}

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Tổ hợp trạng thái pháp lý / hoạt động vô lý → thông báo lỗi; hợp lệ → null. */
export function checkIndustrialStatus(legal: LegalStatus | null, operating: OperatingStatus | null): string | null {
  if (!legal || !operating) return null;
  const active: OperatingStatus[] = ['operating', 'partially_operating', 'under_construction'];
  if (legal === 'planned' && active.includes(operating)) {
    return 'khu mới ở trạng thái quy hoạch không thể ghi là đang hoạt động/xây dựng — cần quyết định thành lập';
  }
  if (legal === 'terminated' && active.includes(operating)) return 'khu đã chấm dứt không thể đang hoạt động';
  return null;
}

/** Kiểm tra sơ bộ chuỗi hình học ranh giới (PostGIS sẽ kiểm tra đầy đủ bằng ST_IsValid). */
export function checkGeometryText(format: 'geojson' | 'wkt', text: string): string | null {
  if (format === 'wkt') {
    return /^\s*(MULTI)?POLYGON\s*\(/i.test(text) ? null : 'WKT phải là POLYGON hoặc MULTIPOLYGON';
  }
  let g: any;
  try { g = JSON.parse(text); } catch { return 'GeoJSON không đọc được'; }
  if (g?.type === 'Feature') g = g.geometry;
  if (g?.type !== 'Polygon' && g?.type !== 'MultiPolygon') return 'GeoJSON phải là Polygon hoặc MultiPolygon';
  const rings: number[][][] = g.type === 'Polygon' ? g.coordinates : (g.coordinates ?? []).flat();
  if (!Array.isArray(rings) || rings.length === 0) return 'GeoJSON không có toạ độ';
  for (const ring of rings) {
    if (!Array.isArray(ring) || ring.length < 4) return 'mỗi vòng polygon cần ít nhất 4 điểm';
    for (const pt of ring) {
      if (!Array.isArray(pt) || !inVietnam({ lng: Number(pt[0]), lat: Number(pt[1]) })) return 'ranh giới có điểm nằm ngoài Việt Nam hoặc sai thứ tự [kinh độ, vĩ độ]';
    }
    const [a, b] = [ring[0]!, ring[ring.length - 1]!];
    if (a[0] !== b[0] || a[1] !== b[1]) return 'vòng polygon chưa khép kín';
  }
  return null;
}

// ───────────────────────── Trạng thái hiển thị công khai ─────────────────────────

/**
 * Trạng thái chứng nhận OCOP hiển thị công khai: hết hạn tính theo `valid_until`,
 * kể cả khi nguồn vẫn ghi "valid". Thu hồi luôn thắng.
 */
export function ocopPublicStatus(p: { certification_status: CertificationStatus | null; valid_until?: string | null }, today = new Date()): CertificationStatus {
  const s = p.certification_status ?? 'unknown';
  if (s === 'revoked') return 'revoked';
  if (p.valid_until && p.valid_until < isoDay(today)) return 'expired';
  if (s === 'expired') return 'expired';
  return s === 'valid' ? 'valid' : 'unknown';
}

export type IndustrialDisplay = 'operating' | 'partially_operating' | 'under_construction' | 'established' | 'planned' | 'inactive' | 'unknown';

/**
 * Lớp hiển thị cho KCN/CCN. "Quy hoạch" luôn hiển thị là quy hoạch, bất kể trạng thái hoạt động ghi gì,
 * để không bao giờ biến một khu chỉ có trên giấy thành địa điểm đang hoạt động.
 */
export function industrialDisplayClass(legal: LegalStatus | null, operating: OperatingStatus | null): IndustrialDisplay {
  if (legal === 'planned') return 'planned';
  if (legal === 'terminated' || operating === 'suspended') return 'inactive';
  if (legal === 'established' || legal === 'expanded') {
    if (operating === 'operating') return 'operating';
    if (operating === 'partially_operating') return 'partially_operating';
    if (operating === 'under_construction') return 'under_construction';
    return 'established';
  }
  return 'unknown';
}

export const INDUSTRIAL_DISPLAY_LABEL: Record<IndustrialDisplay, string> = {
  operating: 'Đang hoạt động',
  partially_operating: 'Hoạt động một phần',
  under_construction: 'Đang xây dựng hạ tầng',
  established: 'Đã thành lập',
  planned: 'Quy hoạch (chưa thành lập)',
  inactive: 'Tạm dừng / chấm dứt',
  unknown: 'Chưa rõ trạng thái',
};

export const VERIFICATION_LABEL: Record<VerificationStatus, string> = {
  official_verified: 'Xác minh chính thức',
  cross_checked: 'Đã đối chiếu',
  unverified: 'Chưa xác minh',
  rejected: 'Đã loại',
};

/** Bản ghi có được lên lớp điểm công khai không. */
export function isPointPublishable(r: {
  latitude: number | null;
  longitude: number | null;
  geocode_precision?: GeocodePrecision | null;
  verification_status: VerificationStatus | null;
}, requirePrecision = true): boolean {
  if (r.verification_status === 'rejected' || r.verification_status === null) return false;
  if (r.latitude === null || r.longitude === null) return false;
  if (!inVietnam({ lat: r.latitude, lng: r.longitude })) return false;
  if (requirePrecision && !PUBLISHABLE_PRECISIONS.has((r.geocode_precision ?? 'unknown') as GeocodePrecision)) return false;
  return true;
}

// ───────────────────────── Chuyển trạng thái ─────────────────────────

const VERIFICATION_TRANSITIONS: Record<VerificationStatus, VerificationStatus[]> = {
  unverified: ['cross_checked', 'official_verified', 'rejected'],
  cross_checked: ['official_verified', 'unverified', 'rejected'],
  official_verified: ['cross_checked', 'unverified', 'rejected'], // hạ bậc khi nguồn đổi / cần xác minh lại
  rejected: ['unverified'], // mở lại để duyệt lại
};

export function canTransitionVerification(from: VerificationStatus, to: VerificationStatus): boolean {
  return VERIFICATION_TRANSITIONS[from]?.includes(to) ?? false;
}

const LEGAL_TRANSITIONS: Record<LegalStatus, LegalStatus[]> = {
  unknown: ['planned', 'established', 'expanded', 'terminated'],
  planned: ['established', 'terminated', 'unknown'],
  established: ['expanded', 'terminated', 'unknown'],
  expanded: ['expanded', 'terminated', 'unknown'],
  terminated: ['unknown'],
};

/** Chuyển trạng thái pháp lý KCN/CCN. Không thể nhảy ngược từ đã thành lập về quy hoạch. */
export function canTransitionLegal(from: LegalStatus, to: LegalStatus): boolean {
  if (from === to) return true;
  return LEGAL_TRANSITIONS[from]?.includes(to) ?? false;
}

// ───────────────────────── Phát hiện trùng lặp ─────────────────────────

export interface DedupeRecord {
  id: string;
  name: string;
  tax_id?: string | null;
  decision_no?: string | null;
  address?: string | null;
  province?: string | null;
}

export type DuplicateReason = 'same_tax_id' | 'same_decision_no' | 'same_name_address' | 'similar_name_same_province';

export interface DuplicateCandidate {
  a: string;
  b: string;
  reason: DuplicateReason;
  /** 0–1. Kể cả 1.0 cũng không tự gộp: mọi cặp đều vào hàng đợi duyệt. */
  score: number;
}

const LEGAL_FORM_WORDS = /\b(cong ty|cty|tnhh|co phan|cp|mtv|mot thanh vien|hop tac xa|htx|ho kinh doanh|hkd|co so|to hop tac|doanh nghiep tu nhan|dntn)\b/g;

export function normalizeName(name: string): string {
  return removeDiacritics(name).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

function coreName(name: string): string {
  return normalizeName(name).replace(LEGAL_FORM_WORDS, ' ').replace(/\s+/g, ' ').trim();
}

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  const t = ` ${s} `;
  for (let i = 0; i < t.length - 1; i++) {
    const g = t.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

function numbersOf(name: string): string {
  return (name.match(/\d+/g) ?? []).join(' ');
}

/** Hệ số Dice trên bigram ký tự, 0–1. */
export function nameSimilarity(a: string, b: string): number {
  const x = bigrams(coreName(a)), y = bigrams(coreName(b));
  let inter = 0, total = 0;
  for (const [g, n] of x) { inter += Math.min(n, y.get(g) ?? 0); total += n; }
  for (const n of y.values()) total += n;
  return total === 0 ? 0 : (2 * inter) / total;
}

/**
 * Liệt kê cặp nghi trùng. Thận trọng: không bao giờ gộp tự động, kể cả trùng mã số thuế
 * (chi nhánh có thể dùng chung MST gốc) — tất cả đi vào hàng đợi duyệt thủ công.
 */
export function findDuplicateCandidates(records: DedupeRecord[], fuzzyThreshold = 0.85): DuplicateCandidate[] {
  const out: DuplicateCandidate[] = [];
  const seen = new Set<string>();
  const push = (a: string, b: string, reason: DuplicateReason, score: number) => {
    const [x, y] = a < b ? [a, b] : [b, a];
    const key = `${x}|${y}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ a: x, b: y, reason, score });
  };

  const byKey = (key: (r: DedupeRecord) => string | null, reason: DuplicateReason) => {
    const groups = new Map<string, string[]>();
    for (const r of records) {
      const k = key(r);
      if (!k) continue;
      groups.set(k, [...(groups.get(k) ?? []), r.id]);
    }
    for (const ids of groups.values()) for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) push(ids[i]!, ids[j]!, reason, 1);
  };

  byKey((r) => r.tax_id?.trim() || null, 'same_tax_id');
  byKey((r) => (r.decision_no ? normalizeName(r.decision_no) : null), 'same_decision_no');
  byKey((r) => (r.address ? `${normalizeName(r.name)}|${normalizeName(r.address)}` : null), 'same_name_address');

  // Tên gần giống, cùng tỉnh → chỉ là gợi ý cho người duyệt.
  const byProvince = new Map<string, DedupeRecord[]>();
  for (const r of records) {
    const p = r.province ? normalizeName(r.province) : '';
    byProvince.set(p, [...(byProvince.get(p) ?? []), r]);
  }
  for (const [prov, rs] of byProvince) {
    if (!prov) continue;
    for (let i = 0; i < rs.length; i++) {
      for (let j = i + 1; j < rs.length; j++) {
        // "CCN số 1" và "CCN số 2" là hai khu khác nhau: phần số khác nhau thì không ghép theo tên.
        if (numbersOf(rs[i]!.name) !== numbersOf(rs[j]!.name)) continue;
        const s = nameSimilarity(rs[i]!.name, rs[j]!.name);
        if (s >= fuzzyThreshold) push(rs[i]!.id, rs[j]!.id, 'similar_name_same_province', Math.round(s * 100) / 100);
      }
    }
  }
  return out;
}

// ───────────────────────── Khớp tên tỉnh giữa các nguồn ─────────────────────────

/** Khoá so khớp tên tỉnh: bỏ dấu, bỏ tiền tố "Tỉnh"/"Thành phố"/"TP." — "Thành phố Hà Nội" ≡ "Hà Nội". */
export function provinceKey(name: string): string {
  return normalizeName(name).replace(/^(tinh|thanh pho|tp)\s+/, '').trim();
}

/**
 * Tìm province_id theo tên nguồn ghi. Chỉ trả về khi khớp đúng một tỉnh trong danh mục hiện hành;
 * tên tỉnh cũ (trước sắp xếp 2025) sẽ không khớp và phải vào hàng đợi duyệt, không tự quy đổi.
 */
export function matchProvince(name: string | null | undefined, provinces: Iterable<{ province_id: string; province_name: string }>): string | null {
  if (!name) return null;
  const k = provinceKey(name);
  if (!k) return null;
  const hits = [...provinces].filter((p) => provinceKey(p.province_name) === k);
  return hits.length === 1 ? hits[0]!.province_id : null;
}

// ───────────────────────── Ngành sản phẩm OCOP ─────────────────────────
// 6 nhóm sản phẩm của Bộ tiêu chí OCOP (Quyết định 148/QĐ-TTg, 24/02/2023). Mã do CSDL tính từ product_group
// của nguồn (econ.ocop_sector, pipeline/sql/003_econ.sql); không suy từ tên sản phẩm.

export const OCOP_SECTORS = ['food', 'beverage', 'herbal', 'textile', 'souvenir_decor', 'rural_tourism'] as const;
export type OcopSector = (typeof OCOP_SECTORS)[number];
type SectorLang = 'vi' | 'en' | 'zh' | 'ja' | 'ko';

/** Tên ngành (thuật ngữ chung, không phải dữ liệu nguồn) cho 5 ngôn ngữ giao diện. */
export const OCOP_SECTOR_LABEL: Record<SectorLang, Record<OcopSector, string>> = {
  vi: { food: 'Thực phẩm', beverage: 'Đồ uống', herbal: 'Thảo dược', textile: 'Vải và may mặc',
        souvenir_decor: 'Lưu niệm – nội thất – trang trí', rural_tourism: 'Du lịch cộng đồng, du lịch nông nghiệp' },
  en: { food: 'Food', beverage: 'Beverages', herbal: 'Herbal products', textile: 'Textiles & garments',
        souvenir_decor: 'Souvenirs, furniture & décor', rural_tourism: 'Community & agri-tourism' },
  zh: { food: '食品', beverage: '饮料', herbal: '草本药材产品', textile: '纺织服装',
        souvenir_decor: '纪念品、家具与装饰品', rural_tourism: '社区及农业旅游' },
  ja: { food: '食品', beverage: '飲料', herbal: '薬草・ハーブ製品', textile: '繊維・衣料品',
        souvenir_decor: '土産品・家具・装飾品', rural_tourism: 'コミュニティ・農業観光' },
  ko: { food: '식품', beverage: '음료', herbal: '약초 제품', textile: '섬유·의류',
        souvenir_decor: '기념품·가구·장식품', rural_tourism: '지역사회·농업 관광' },
};

/** Từ khoá tìm kiếm thêm (ngoài tên ngành) để nhà đầu tư gõ bằng ngôn ngữ của mình. */
const SECTOR_KEYWORDS: Record<OcopSector, string[]> = {
  food: ['thuc pham', 'food', 'foods', 'agri food', '食品', '食物', '식품', '농식품'],
  beverage: ['do uong', 'beverage', 'drink', 'drinks', 'tea', 'coffee', 'wine', '饮料', '飲料', '飲み物', '음료'],
  herbal: ['thao duoc', 'duoc lieu', 'herbal', 'herb', 'herbs', 'medicinal', '草药', '药材', '薬草', 'ハーブ', '약초', '한방'],
  textile: ['may mac', 'det may', 'textile', 'textiles', 'garment', 'garments', 'apparel', '纺织', '服装', '繊維', '衣料', '섬유', '의류'],
  souvenir_decor: ['luu niem', 'noi that', 'trang tri', 'thu cong', 'my nghe', 'souvenir', 'souvenirs', 'furniture', 'decor', 'handicraft', 'handicrafts', 'craft',
    '纪念品', '家具', '工艺品', '土産', 'お土産', '家具', '工芸', '기념품', '가구', '공예'],
  rural_tourism: ['du lich', 'tourism', 'agritourism', 'homestay', '旅游', '観光', '관광'],
};

/** Ngành khớp với chuỗi tìm kiếm (mọi ngôn ngữ). Khớp cả cụm, không khớp nửa từ Latin ("tea" không khớp "teak"). */
export function matchOcopSectors(text: string): OcopSector[] {
  const q = removeDiacritics(text).toLowerCase().trim();
  if (q.length < 2) return [];
  const isLatin = /^[a-z0-9\s&,.'-]+$/.test(q);
  return OCOP_SECTORS.filter((s) => {
    const words = [...SECTOR_KEYWORDS[s], ...Object.values(OCOP_SECTOR_LABEL).map((l) => removeDiacritics(l[s]).toLowerCase())];
    return words.some((w) => {
      if (!isLatin) return w.includes(q) || q.includes(w);
      const re = new RegExp(`(^|[^a-z])${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`);
      return (q.length >= 3 && re.test(w)) || new RegExp(`(^|[^a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`).test(q);
    });
  });
}

export function isOcopSector(x: unknown): x is OcopSector {
  return typeof x === 'string' && (OCOP_SECTORS as readonly string[]).includes(x);
}
