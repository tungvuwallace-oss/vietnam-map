// Đọc và kiểm tra tham số query. Lỗi ném HttpError(400) để route trả thông báo tiếng Việt.

import { inVietnam } from '@vnmap/core';

export class HttpError extends Error {
  constructor(public statusCode: number, message: string) {
    super(message);
  }
}

export type Query = Record<string, string | undefined>;

export function num(q: Query, key: string, opts: { min?: number; max?: number; def?: number } = {}): number | undefined {
  const raw = q[key];
  if (raw === undefined || raw === '') return opts.def;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new HttpError(400, `Tham số ${key} phải là số`);
  if (opts.min !== undefined && n < opts.min) throw new HttpError(400, `Tham số ${key} phải ≥ ${opts.min}`);
  if (opts.max !== undefined && n > opts.max) throw new HttpError(400, `Tham số ${key} phải ≤ ${opts.max}`);
  return n;
}

/** "lng,lat" → [lng, lat] */
export function lngLat(raw: string | undefined, key: string): [number, number] {
  const parts = (raw ?? '').split(',').map(Number);
  if (parts.length !== 2 || parts.some((n) => !Number.isFinite(n))) throw new HttpError(400, `Tham số ${key} phải dạng "kinh độ,vĩ độ"`);
  const [lng, lat] = parts as [number, number];
  if (!inVietnam({ lng, lat })) throw new HttpError(400, `Điểm ${key} nằm ngoài Việt Nam`);
  return [lng, lat];
}

/** "minLng,minLat,maxLng,maxLat" */
export function bbox(raw: string | undefined): [number, number, number, number] | undefined {
  if (!raw) return undefined;
  const p = raw.split(',').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isFinite(n))) throw new HttpError(400, 'bbox phải dạng "minLng,minLat,maxLng,maxLat"');
  const [a, b, c, d] = p as [number, number, number, number];
  if (a >= c || b >= d) throw new HttpError(400, 'bbox: giá trị min phải nhỏ hơn max');
  if (c - a > 40 || d - b > 40) throw new HttpError(400, 'bbox quá rộng');
  return [a, b, c, d];
}

export function list(q: Query, key: string, allowed?: readonly string[]): string[] | undefined {
  const raw = q[key];
  if (!raw) return undefined;
  const items = raw.split(',').map((s) => s.trim()).filter(Boolean);
  if (allowed) {
    const bad = items.filter((i) => !allowed.includes(i));
    if (bad.length) throw new HttpError(400, `${key}: giá trị không hợp lệ ${bad.join(', ')} (cho phép: ${allowed.join(', ')})`);
  }
  return items;
}

/**
 * Dựng mệnh đề WHERE có tham số ($1, $2, …) — tránh nối chuỗi SQL từ dữ liệu người dùng.
 */
export class Where {
  readonly parts: string[] = [];
  readonly params: unknown[] = [];

  add(sqlWithPlaceholders: string, ...values: unknown[]): this {
    let sql = sqlWithPlaceholders;
    for (const v of values) {
      this.params.push(v);
      sql = sql.replace('?', `$${this.params.length}`);
    }
    this.parts.push(sql);
    return this;
  }

  param(v: unknown): string {
    this.params.push(v);
    return `$${this.params.length}`;
  }

  toString(): string {
    return this.parts.length ? `WHERE ${this.parts.join(' AND ')}` : '';
  }
}

/** Bộ lọc không gian chung cho các lớp bản đồ: bbox, bán kính quanh điểm, tỉnh/xã. */
export function spatialFilters(w: Where, q: Query, geomCol: string, opts: { provinceCol: string; communeCol: string }): void {
  const box = bbox(q.bbox);
  if (box) w.add(`${geomCol} && ST_MakeEnvelope(?, ?, ?, ?, 4326)`, ...box);
  const radius = num(q, 'radius_m', { min: 1, max: 200_000 });
  if (radius !== undefined) {
    const lat = num(q, 'lat', { min: -90, max: 90 });
    const lng = num(q, 'lng', { min: -180, max: 180 });
    if (lat === undefined || lng === undefined) throw new HttpError(400, 'radius_m cần kèm lat và lng');
    w.add(`ST_DWithin(${geomCol}::geography, ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography, ?)`, lng, lat, radius);
  }
  if (q.province) w.add(`app.vn_ascii(${opts.provinceCol}) = app.vn_ascii(?)`, q.province);
  if (q.commune) w.add(`app.vn_ascii(${opts.communeCol}) = app.vn_ascii(?)`, q.commune);
}

export function limit(q: Query, def = 500, max = 5000): number {
  return num(q, 'limit', { min: 1, max, def })!;
}
