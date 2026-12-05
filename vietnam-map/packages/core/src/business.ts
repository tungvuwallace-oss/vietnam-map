// Cổng doanh nghiệp: kiểm tra dữ liệu tự khai — dùng chung cho API và web.
// Chỉ phần TỰ KHAI được doanh nghiệp sửa; tên, sản phẩm, sao, quyết định công nhận… luôn đến từ nguồn chính thức.

import { LANGS, type Lang } from './editions.ts';
import { inVietnam } from './routing.ts';

/** Phiên bản điều khoản sử dụng cổng doanh nghiệp — tăng khi nội dung điều khoản đổi. */
export const BIZ_TERMS_VERSION = 'biz-2026-12-05';

export const BIZ_SEEKING = ['investment', 'distribution', 'export', 'technology', 'joint_venture', 'raw_material'] as const;
export type BizSeeking = (typeof BIZ_SEEKING)[number];

export const BIZ_EMPLOYEE_RANGES = ['1-9', '10-49', '50-199', '200-999', '1000+'] as const;

export const BIZ_LIMITS = { description: 4000, note: 2000, short: 300, listItems: 30 } as const;

export type I18nText = Partial<Record<Lang, string>>;

export interface EntityProfileInput {
  description?: I18nText;
  cooperation_note?: I18nText;
  seeking?: string[];
  website?: string | null;
  public_email?: string | null;
  public_phone?: string | null;
  founded_year?: number | null;
  employees_range?: string | null;
  annual_capacity?: string | null;
  export_markets?: string[];
  certifications?: string[];
  /** null = xoá vị trí tự khai. */
  location?: { lat: number; lng: number } | null;
}

export interface ProductProfileInput {
  description?: I18nText;
  specifications?: string | null;
  annual_output?: string | null;
  min_order?: string | null;
}

export type Validation<T> = { ok: true; value: T } | { ok: false; errors: string[] };

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]{1,64}@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

export function isEmail(s: unknown): s is string {
  return typeof s === 'string' && s.length <= 254 && EMAIL_RE.test(s);
}

/** Mật khẩu: 10–200 ký tự, có cả chữ và số. Trả về mã lỗi hoặc null. */
export function passwordProblem(pw: unknown): string | null {
  if (typeof pw !== 'string' || pw.length < 10) return 'password_too_short';
  if (pw.length > 200) return 'password_too_long';
  if (!/\p{L}/u.test(pw) || !/\d/.test(pw)) return 'password_needs_letter_and_digit';
  return null;
}

/** Chuỗi ngắn: bỏ ký tự điều khiển, cắt khoảng trắng; rỗng → null. */
function clean(s: unknown, max: number): string | null | undefined {
  if (s === undefined) return undefined;
  if (s === null) return null;
  if (typeof s !== 'string') return undefined;
  const v = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  return v ? v.slice(0, max) : null;
}

function i18n(x: unknown, max: number, field: string, errors: string[]): I18nText | undefined {
  if (x === undefined) return undefined;
  if (x === null || typeof x !== 'object' || Array.isArray(x)) {
    errors.push(`${field}: phải là object {vi, en, zh, ja, ko}`);
    return undefined;
  }
  const out: I18nText = {};
  for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
    if (!(LANGS as readonly string[]).includes(k)) { errors.push(`${field}: ngôn ngữ không hỗ trợ "${k}"`); continue; }
    if (typeof v !== 'string') { if (v != null) errors.push(`${field}.${k}: phải là chuỗi`); continue; }
    if (v.length > max) { errors.push(`${field}.${k}: tối đa ${max} ký tự`); continue; }
    const t = clean(v, max);
    if (t) out[k as Lang] = t;
  }
  return out;
}

function strList(x: unknown, field: string, errors: string[], each: (s: string) => string | null): string[] | undefined {
  if (x === undefined) return undefined;
  if (!Array.isArray(x)) { errors.push(`${field}: phải là mảng`); return undefined; }
  if (x.length > BIZ_LIMITS.listItems) { errors.push(`${field}: tối đa ${BIZ_LIMITS.listItems} mục`); return undefined; }
  const out: string[] = [];
  for (const it of x) {
    const v = typeof it === 'string' ? each(it.trim()) : null;
    if (v === null) { errors.push(`${field}: giá trị không hợp lệ "${String(it).slice(0, 40)}"`); continue; }
    if (!out.includes(v)) out.push(v);
  }
  return out;
}

function url(s: unknown, errors: string[]): string | null | undefined {
  const v = clean(s, BIZ_LIMITS.short);
  if (v == null) return v;
  try {
    const u = new URL(v.includes('://') ? v : `https://${v}`);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error();
    if (!u.hostname.includes('.')) throw new Error();
    return u.toString();
  } catch {
    errors.push('website: địa chỉ không hợp lệ');
    return undefined;
  }
}

export function validateEntityProfile(b: unknown): Validation<EntityProfileInput> {
  const errors: string[] = [];
  if (!b || typeof b !== 'object') return { ok: false, errors: ['Thiếu dữ liệu'] };
  const x = b as Record<string, unknown>;
  const v: EntityProfileInput = {};
  v.description = i18n(x.description, BIZ_LIMITS.description, 'description', errors);
  v.cooperation_note = i18n(x.cooperation_note, BIZ_LIMITS.note, 'cooperation_note', errors);
  v.seeking = strList(x.seeking, 'seeking', errors, (s) => ((BIZ_SEEKING as readonly string[]).includes(s) ? s : null));
  v.export_markets = strList(x.export_markets, 'export_markets', errors, (s) => (/^[A-Za-z]{2}$/.test(s) ? s.toUpperCase() : null));
  v.certifications = strList(x.certifications, 'certifications', errors, (s) => (s && s.length <= 80 ? s : null));
  if ('website' in x) v.website = url(x.website, errors);
  if ('public_email' in x) {
    const e = clean(x.public_email, 254);
    if (e != null && !isEmail(e)) errors.push('public_email: email không hợp lệ');
    else v.public_email = e;
  }
  if ('public_phone' in x) {
    const p = clean(x.public_phone, 40);
    if (p != null && !/^\+?[\d\s().-]{6,30}$/.test(p)) errors.push('public_phone: số điện thoại không hợp lệ');
    else v.public_phone = p;
  }
  if ('founded_year' in x) {
    const y = x.founded_year;
    if (y === null || y === '') v.founded_year = null;
    else if (Number.isInteger(Number(y)) && Number(y) >= 1900 && Number(y) <= new Date().getFullYear()) v.founded_year = Number(y);
    else errors.push('founded_year: năm không hợp lệ');
  }
  if ('employees_range' in x) {
    const r = x.employees_range;
    if (r === null || r === '') v.employees_range = null;
    else if ((BIZ_EMPLOYEE_RANGES as readonly unknown[]).includes(r)) v.employees_range = r as string;
    else errors.push(`employees_range: chọn một trong ${BIZ_EMPLOYEE_RANGES.join(', ')}`);
  }
  if ('annual_capacity' in x) v.annual_capacity = clean(x.annual_capacity, BIZ_LIMITS.short);
  if ('location' in x) {
    const l = x.location as { lat?: unknown; lng?: unknown } | null;
    if (l === null) v.location = null;
    else {
      const lat = Number(l?.lat), lng = Number(l?.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) errors.push('location: cần lat, lng là số');
      else if (!inVietnam({ lat, lng })) errors.push('location: điểm nằm ngoài Việt Nam');
      else v.location = { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
    }
  }
  for (const k of Object.keys(v) as (keyof EntityProfileInput)[]) if (v[k] === undefined) delete v[k];
  return errors.length ? { ok: false, errors } : { ok: true, value: v };
}

export function validateProductProfile(b: unknown): Validation<ProductProfileInput> {
  const errors: string[] = [];
  if (!b || typeof b !== 'object') return { ok: false, errors: ['Thiếu dữ liệu'] };
  const x = b as Record<string, unknown>;
  const v: ProductProfileInput = {};
  v.description = i18n(x.description, BIZ_LIMITS.description, 'description', errors);
  for (const k of ['specifications', 'annual_output', 'min_order'] as const) if (k in x) v[k] = clean(x[k], BIZ_LIMITS.short);
  for (const k of Object.keys(v) as (keyof ProductProfileInput)[]) if (v[k] === undefined) delete v[k];
  return errors.length ? { ok: false, errors } : { ok: true, value: v };
}

/** Chọn văn bản theo ngôn ngữ, lùi về các ngôn ngữ dự phòng. Trả cả ngôn ngữ thực dùng để hiển thị nhãn. */
export function pickText(t: I18nText | null | undefined, order: Lang[]): { text: string; lang: Lang } | null {
  if (!t) return null;
  for (const l of [...order, ...LANGS]) if (t[l]) return { text: t[l]!, lang: l };
  return null;
}
