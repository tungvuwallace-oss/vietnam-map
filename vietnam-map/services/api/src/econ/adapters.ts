// Adapter cho từng định dạng nguồn → định dạng chuẩn (template của vietnam_map_local_economic_data_starter).
// Mỗi nguồn một adapter; adapter chỉ đổi tên cột / ánh xạ mã, KHÔNG bịa giá trị còn thiếu.

import type { EconKind } from '@vnmap/core';

export type Row = Record<string, string>;

export interface Adapter {
  /** Tên file (không phân biệt hoa thường) mà adapter nhận diện. */
  file: string;
  kind: EconKind;
  describe: string;
  /** Header bắt buộc để chắc chắn đúng định dạng. */
  signature: string[];
  map: (row: Row, ctx: AdapterContext) => { row: Row; notes: string[] };
}

export interface AdapterContext {
  /** province_id (VN-P-001) → tên tỉnh, lấy từ econ.admin_areas. */
  provinces: Map<string, string>;
  /** Thời điểm nhập — dùng cho collected_at khi nguồn không ghi (đây đúng là lúc Vietnam Map thu thập). */
  importedAt: string;
}

// Template "Vietnam_Map_Local_Data" (xlsx/CSV tiếng Việt): mã viết hoa.
const VERIFICATION: Record<string, string> = {
  VERIFIED_LEGAL: 'official_verified',
  VERIFIED_OFFICIAL: 'official_verified',
  CROSS_CHECKED: 'cross_checked',
  UNVERIFIED: 'unverified',
};
const ENTITY_TYPE: Record<string, string> = {
  DOANH_NGHIEP: 'enterprise', HTX: 'cooperative', HO_KINH_DOANH: 'household_business',
  TO_HOP_TAC: 'cooperative_group', CO_SO_SAN_XUAT: 'production_establishment',
};
const ACTIVITY: Record<string, string> = { ACTIVE: 'active', INACTIVE: 'inactive', UNKNOWN: 'unknown', UNVERIFIED: 'unknown' };
const PARK_TYPE: Record<string, string> = {
  GENERAL: 'industrial_park', SPECIALIZED: 'industrial_park', ECO_SUPPORT: 'industrial_park',
  HIGH_TECH: 'high_tech_park', EXPORT_PROCESSING: 'export_processing_zone', OTHER: 'other',
};
/** Template gộp pháp lý + hoạt động vào một cột; tách ra hai cột của mô hình chuẩn. */
const INDUSTRIAL_STATUS: Record<string, [string, string]> = {
  PLANNED: ['planned', 'unknown'],
  ESTABLISHED: ['established', 'unknown'],
  UNDER_CONSTRUCTION: ['established', 'under_construction'],
  OPERATING: ['established', 'operating'],
  SUSPENDED: ['unknown', 'suspended'],
  UNKNOWN: ['unknown', 'unknown'],
};

function code(map: Record<string, string>, raw: string | undefined, field: string, notes: string[]): string {
  const v = (raw ?? '').trim();
  if (!v) return '';
  const out = map[v.toUpperCase()];
  if (out === undefined) {
    notes.push(`${field}: mã "${v}" không có trong danh mục template`);
    return v; // để bộ kiểm tra báo lỗi enum, không tự đoán
  }
  return out;
}

function provinceName(id: string | undefined, ctx: AdapterContext, notes: string[]): string {
  if (!id) return '';
  const name = ctx.provinces.get(id.trim());
  if (!name) notes.push(`province_id "${id}" chưa có trong danh mục 34 tỉnh`);
  return name ?? '';
}

const dateOnly = (s: string | undefined) => (s ?? '').trim();

export const LOCAL_TEMPLATE_ADAPTERS: Adapter[] = [
  {
    file: 'ocop_chu_the.csv',
    kind: 'ocop_entities',
    describe: 'Chủ thể OCOP — template Vietnam_Map_Local_Data',
    signature: ['entity_id', 'entity_name', 'entity_type', 'source_record_url'],
    map: (r, ctx) => {
      const notes: string[] = [];
      return {
        notes,
        row: {
          id: r.entity_id ?? '', entity_type: code(ENTITY_TYPE, r.entity_type, 'entity_type', notes),
          display_name: r.entity_name ?? '', legal_name: '', tax_id: r.tax_code ?? '',
          address_source: r.address_full ?? '', address_current: r.address_full ?? '',
          province_name_current: provinceName(r.province_id, ctx, notes), commune_name_current: r.commune_name ?? '',
          latitude: r.latitude ?? '', longitude: r.longitude ?? '',
          geocode_precision: '', // template không ghi độ chính xác → không lên lớp điểm cho tới khi được bổ sung
          website: r.website ?? '', public_phone: r.phone_public ?? '',
          record_status: code(ACTIVITY, r.activity_status, 'activity_status', notes) || 'unknown',
          verification_status: code(VERIFICATION, r.verification_status, 'verification_status', notes),
          source_id: r.source_id ?? '', source_url: r.source_record_url ?? '', source_document_number: r.source_document_no ?? '',
          collected_at: r.created_at || ctx.importedAt, last_verified_at: dateOnly(r.last_verified_at),
        },
      };
    },
  },
  {
    file: 'ocop_san_pham.csv',
    kind: 'ocop_products',
    describe: 'Sản phẩm OCOP — template Vietnam_Map_Local_Data',
    signature: ['product_id', 'entity_id', 'product_name', 'ocop_star_rating'],
    map: (r, ctx) => {
      const notes: string[] = [];
      const validTo = dateOnly(r.valid_to);
      return {
        notes,
        row: {
          id: r.product_id ?? '', entity_id: r.entity_id ?? '', product_name: r.product_name ?? '',
          product_group: r.product_group ?? '', product_description: r.product_description ?? '',
          star_rating: r.ocop_star_rating ?? '', recognition_decision_no: r.recognition_decision_no ?? '',
          recognition_date: dateOnly(r.recognition_date), valid_until: validTo,
          // Template không có cột trạng thái chứng nhận: chỉ ghi "valid" khi có quyết định + hạn; còn lại "unknown".
          // Hết hạn được tính lúc hiển thị từ valid_until.
          certification_status: r.recognition_decision_no && validTo ? 'valid' : 'unknown',
          product_image_url: r.image_url ?? '',
          verification_status: code(VERIFICATION, r.verification_status, 'verification_status', notes),
          source_id: r.source_id ?? '', source_url: r.source_record_url ?? '',
          collected_at: ctx.importedAt, last_verified_at: dateOnly(r.last_verified_at),
        },
      };
    },
  },
  ...(['kcn', 'ccn'] as const).map((which): Adapter => ({
    file: `${which}.csv`,
    kind: which === 'kcn' ? 'industrial_parks' : 'industrial_clusters',
    describe: `${which.toUpperCase()} — template Vietnam_Map_Local_Data`,
    signature: [which === 'kcn' ? 'industrial_park_id' : 'industrial_cluster_id', 'official_name', 'legal_status'],
    map: (r, ctx) => {
      const notes: string[] = [];
      const raw = (r.legal_status ?? '').trim().toUpperCase();
      const st = INDUSTRIAL_STATUS[raw];
      if (raw && !st) notes.push(`legal_status: mã "${r.legal_status}" không có trong danh mục template`);
      const [legal, operating] = st ?? [raw ? r.legal_status! : '', raw ? 'unknown' : ''];
      const row: Row = {
        id: (which === 'kcn' ? r.industrial_park_id : r.industrial_cluster_id) ?? '',
        name: r.official_name ?? '',
        province_name_current: provinceName(r.province_id, ctx, notes), commune_name_current: r.commune_name ?? '',
        address_source: r.address_full ?? '', latitude: r.latitude ?? '', longitude: r.longitude ?? '',
        legal_status: legal, operating_status: operating,
        area_ha_planned: r.area_planned_ha ?? '',
        // area_cleared_ha / area_infrastructure_ha không tương đương "established/operating" → không ánh xạ.
        occupancy_rate_pct: r.occupancy_rate_pct ?? '',
        infrastructure_developer: r.infrastructure_investor ?? '', decision_date: dateOnly(r.establishment_date),
        verification_status: code(VERIFICATION, r.verification_status, 'verification_status', notes),
        source_id: r.source_id ?? '', source_url: r.source_record_url ?? '',
        collected_at: ctx.importedAt, last_verified_at: dateOnly(r.last_verified_at),
      };
      if (which === 'kcn') {
        row.park_type = code(PARK_TYPE, r.park_type, 'park_type', notes);
        row.investment_decision_no = r.establishment_decision_no ?? '';
      } else {
        row.cluster_type = 'general';
        notes.push('cluster_type: template không có cột loại CCN — tạm ghi "general", cần xác minh');
        row.establishment_decision_no = r.establishment_decision_no ?? '';
      }
      if (r.area_cleared_ha || r.area_infrastructure_ha) notes.push('area_cleared_ha/area_infrastructure_ha giữ ở dữ liệu thô, không ánh xạ sang diện tích thành lập');
      if (r.occupancy_rate_pct) notes.push('occupancy_rate_pct: template không có ngày số liệu — cần bổ sung occupancy_as_of');
      return { row, notes };
    },
  })),
];

export function findAdapter(fileName: string, headers: string[]): Adapter | undefined {
  const base = fileName.split(/[\\/]/).pop()!.toLowerCase();
  return LOCAL_TEMPLATE_ADAPTERS.find((a) => a.file === base && a.signature.every((h) => headers.includes(h)));
}

// ───────────── Danh mục tham chiếu của template Vietnam_Map_Local_Data ─────────────

export function mapSourceCatalogRow(r: Row): Row {
  return {
    source_id: r.source_id ?? '',
    source_owner: r.publisher ?? '',
    source_name: r.source_name ?? '',
    source_url: r.source_url ?? '',
    source_type: r.source_class ?? '',
    coverage: [r.coverage_description, r.applies_to].filter(Boolean).join(' — '),
    notes: [r.collection_notes, r.effective_or_reference_date ? `Ngày tham chiếu: ${r.effective_or_reference_date}` : ''].filter(Boolean).join('. '),
  };
}

export function mapProvinceRow(r: Row) {
  return {
    province_id: (r.province_id ?? '').trim(),
    province_name: (r.province_name ?? '').trim(),
    province_type: r.province_type || null,
    merger_note: r.administrative_merger_note || null,
    effective_date: r.effective_date || null,
    source_id: r.admin_source_id || null,
    verification_status: VERIFICATION[(r.verification_status ?? '').toUpperCase()] ?? 'unverified',
    notes: r.notes || null,
  };
}
