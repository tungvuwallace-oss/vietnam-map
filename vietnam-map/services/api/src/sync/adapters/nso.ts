// Cục Thống kê (Bộ Tài chính) — PX-Web (pxweb.nso.gov.vn): bảng thống kê chính thức "phân theo địa phương".
//
// Cách lấy: trang chọn biến của từng bảng là biểu mẫu công khai (không đăng nhập, không captcha). Ta chọn tất cả giá
// trị và chọn định dạng "JSON-stat file" như người dùng bấm "Tiếp tục". API /api/v1 của máy chủ này trả 404 dưới mức
// gốc nên không dùng được. robots.txt của pxweb.nso.gov.vn: "User-agent: *" không có Disallow.
// Bảng ghi "Thống kê chính thức", "Bản quyền: Không". Ghi nguồn khi hiển thị.
//
// Số liệu theo 63 tỉnh CŨ (trước 01/7/2025). Không cộng dồn, không quy đổi: lưu đúng tên tỉnh nguồn ghi vào
// econ.legacy_area_stats; chỉ gắn tỉnh MỚI mà tỉnh cũ được sáp nhập nguyên vẹn vào (theo admin_areas.merger_note).
// Đơn vị lấy từ mục "Đơn vị tính" của trang bảng, hoặc từ ngoặc trong tên chỉ tiêu; không có thì để trống, không đoán.

import { provinceKey } from '@vnmap/core';
import { withTx } from '../../db.ts';
import { stableHash } from '../parsers.ts';
import type { SyncAdapter, SyncContext } from '../types.ts';

const SOURCE_ID = 'SRC-NSO-PXWEB';
const BASE = 'https://pxweb.nso.gov.vn/pxweb/vi/';

export interface NsoTable {
  db: string;
  table: string;
  /** Bảng có chiều chỉ tiêu (vd V02.01): tiền tố nhãn chỉ tiêu → hậu tố mã. Nhãn không có trong danh sách thì bỏ qua. */
  split?: { dimension: string; codes: Record<string, string> };
}

export const NSO_TABLES: NsoTable[] = [
  { db: 'Dân số và lao động', table: 'V02.01', split: { dimension: 'Chỉ tiêu', codes: { 'Diện tích': 'area', 'Dân số trung bình': 'population', 'Mật độ dân số': 'density' } } },
  { db: 'Dân số và lao động', table: 'V02.37' }, // Lực lượng lao động từ 15 tuổi trở lên
  { db: 'Dân số và lao động', table: 'V02.55' }, // Tỷ lệ lao động đã qua đào tạo
  { db: 'Dân số và lao động', table: 'V02.58' }, // Năng suất lao động
  { db: 'Dân số và lao động', table: 'V02.63' }, // Tỷ lệ thất nghiệp
  { db: 'Doanh nghiệp', table: 'V05.02' },       // DN đăng ký thành lập mới
  { db: 'Doanh nghiệp', table: 'V05.04' },       // DN đang hoạt động 31/12
  { db: 'Doanh nghiệp', table: 'V05.35' },       // Thu nhập bình quân tháng của người lao động trong DN
  { db: 'Công nghiệp', table: 'V07.02' },        // Chỉ số sản xuất công nghiệp
];

export const tableUrl = (t: NsoTable) => `${BASE}${encodeURIComponent(t.db)}/${encodeURIComponent(t.db)}/${t.table}.px/`;

const unescapeHtml = (s: string) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export interface PxForm { action: string; fields: Array<[string, string]>; unit: string | null; updated: string | null }

/** Đọc trang chọn biến: các trường ẩn, toàn bộ giá trị của mọi biến, nút "Tiếp tục"; kèm "Đơn vị tính", "Cập nhật lần cuối". */
export function parsePxForm(html: string, format = 'FileTypeJsonStat'): PxForm {
  const action = html.match(/<form method="post" action="([^"]+)"/)?.[1];
  const fmt = html.match(/<select name="([^"]+OutputFormatDropDownList)"/)?.[1];
  const btn = html.match(/<input type="submit" name="([^"]+ButtonViewTable)" value="([^"]+)"/);
  if (!action || !fmt || !btn) throw new Error('Trang PX-Web không có biểu mẫu chọn biến như mong đợi');
  const fields: Array<[string, string]> = [];
  for (const m of html.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) {
    const n = m[0].match(/name="([^"]+)"/)?.[1];
    if (n) fields.push([unescapeHtml(n), unescapeHtml(m[0].match(/value="([^"]*)"/)?.[1] ?? '')]);
  }
  for (const m of html.matchAll(/<select[^>]*name="([^"]+ValuesListBox)"[^>]*>([\s\S]*?)<\/select>/g)) {
    for (const o of m[2]!.matchAll(/<option[^>]*value="([^"]*)"/g)) fields.push([unescapeHtml(m[1]!), unescapeHtml(o[1]!)]);
  }
  fields.push([fmt, format], [unescapeHtml(btn[1]!), unescapeHtml(btn[2]!)]);
  const info = (cls: string) => {
    const m = html.match(new RegExp(`class="${cls}"[^>]*>[\\s\\S]*?<dd[^>]*>([\\s\\S]*?)</dd>`));
    const v = m ? unescapeHtml(m[1]!.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim() : '';
    return v || null;
  };
  const upd = info('information_lastupdated_heading')?.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return { action: unescapeHtml(action), fields, unit: info('information_unit_heading'), updated: upd ? `${upd[3]}-${upd[2]}-${upd[1]}` : null };
}

export interface Cell { coords: string[]; value: number }
export interface Cube { label: string; dims: Array<{ id: string; labels: string[] }>; cells: Cell[] }

/** JSON-stat 1.x ("dataset") của PX-Web; bỏ BOM và byte NUL cuối tệp mà máy chủ thêm vào. */
export function parseJsonStat(text: string): Cube {
  const ds = JSON.parse(text.replace(/^﻿/, '').replace(/\u0000+\s*$/, '')).dataset;
  const ids: string[] = ds.dimension.id;
  const dims = ids.map((id) => {
    const cat = ds.dimension[id].category;
    const order = Object.entries(cat.index as Record<string, number>).sort((a, b) => a[1] - b[1]).map(([k]) => k);
    return { id, labels: order.map((k) => String(cat.label[k])) };
  });
  const sizes = dims.map((d) => d.labels.length);
  const cells: Cell[] = [];
  const values: Array<number | null> = Array.isArray(ds.value) ? ds.value : Object.assign([], ds.value);
  values.forEach((v, i) => {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return;
    const coords: string[] = [];
    let rest = i;
    for (let d = dims.length - 1; d >= 0; d--) { coords[d] = dims[d]!.labels[rest % sizes[d]!]!; rest = Math.floor(rest / sizes[d]!); }
    cells.push({ coords, value: Number(v) });
  });
  return { label: String(ds.label ?? ''), dims, cells };
}

/** "2024" → official; "Sơ bộ 2025" → preliminary; "Ước tính 2025" → estimate. */
export function parsePeriod(label: string): { year: number; status: 'official' | 'preliminary' | 'estimate' } | null {
  const m = label.trim().match(/^(sơ bộ|ước tính)?\s*(\d{4})$/i);
  if (!m) return null;
  const s = (m[1] ?? '').toLowerCase();
  return { year: Number(m[2]), status: s === 'sơ bộ' ? 'preliminary' : s === 'ước tính' ? 'estimate' : 'official' };
}

// Tên khác nhau giữa merger_note và Cục Thống kê cho cùng một tỉnh cũ (đối chiếu tay, cố định).
const KEY_ALIASES: Record<string, string> = { hcm: 'ho chi minh', 'thua thien hue': 'hue' };
/** Khoá so khớp tên tỉnh cũ: bỏ dấu, bỏ tiền tố Tỉnh/TP; "Ð" (U+00D0, có trong nguồn) coi như "Đ". */
export function legacyKey(name: string): string {
  const k = provinceKey(name.replace(/Ð/g, 'Đ').replace(/ð/g, 'đ').replace(/Đ/g, 'đ'));
  return KEY_ALIASES[k] ?? k;
}

/** Tỉnh cũ → tỉnh mới theo merger_note ("Bắc Giang + Bắc Ninh"; "Không sắp xếp" = giữ nguyên). */
export function legacyMap(areas: Array<{ province_id: string; province_name: string; merger_note: string | null }>): Map<string, string> {
  const m = new Map<string, string>();
  for (const a of areas) {
    const note = (a.merger_note ?? '').trim();
    const parts = !note || /không sắp xếp/i.test(note) ? [a.province_name] : note.split('+');
    for (const p of parts) m.set(legacyKey(p), a.province_id);
  }
  return m;
}

const REGION = /^(dong bang song hong|trung du va mien nui phia bac|bac trung bo va duyen hai mien trung|tay nguyen|dong nam bo|dong bang song cuu long)$/;

export interface LegacyRow {
  indicator_code: string; indicator_name: string; area_kind: 'national' | 'region' | 'province' | 'unknown';
  legacy_area: string; legacy_area_key: string; province_id: string | null; year: number; period_label: string;
  data_status: 'official' | 'preliminary' | 'estimate'; value: number; unit: string | null; source_url: string; source_updated: string | null;
}

/** Bảng → các dòng legacy_area_stats. Chiều địa phương là chiều đầu tiên, chiều năm có tên "Năm". */
export function cubeRows(t: NsoTable, cube: Cube, form: Pick<PxForm, 'unit' | 'updated'>, map: Map<string, string>, warnings: string[]): LegacyRow[] {
  const areaIdx = 0;
  const yearIdx = cube.dims.findIndex((d) => d.id === 'Năm');
  const splitIdx = t.split ? cube.dims.findIndex((d) => d.id === t.split!.dimension) : -1;
  if (yearIdx < 0) { warnings.push(`${t.table}: không có chiều "Năm"`); return []; }
  if (t.split && splitIdx < 0) { warnings.push(`${t.table}: không có chiều "${t.split.dimension}"`); return []; }
  const extra = cube.dims.map((_, i) => i).filter((i) => i !== areaIdx && i !== yearIdx && i !== splitIdx);
  if (extra.some((i) => cube.dims[i]!.labels.length > 1)) { warnings.push(`${t.table}: có chiều chưa cấu hình (${extra.map((i) => cube.dims[i]!.id).join(', ')})`); return []; }
  // Tên hiển thị: bỏ phần mô tả chiều ("chia theo …", "phân theo địa phương") và dấu (*) của nguồn; giữ nguyên chữ.
  const name = cube.label.replace(/\s+chia theo .*$/, '').replace(/\s*\(\*\)/g, '').replace(/\s+phân theo địa phương\s*$/i, '').trim();
  const out: LegacyRow[] = [];
  const skippedSplit = new Set<string>();
  for (const c of cube.cells) {
    const per = parsePeriod(c.coords[yearIdx]!);
    if (!per) continue;
    let code = `NSO:${t.table}`, indName = name, unit = form.unit;
    if (t.split) {
      const label = c.coords[splitIdx]!;
      const hit = Object.entries(t.split.codes).find(([p]) => label.startsWith(p));
      if (!hit) { skippedSplit.add(label); continue; }
      code += `:${hit[1]}`;
      indName = label.replace(/\s*\(.*$/, '').trim();
      unit = label.match(/\(([^)]+)\)/)?.[1] ?? null;
    }
    const area = c.coords[areaIdx]!.replace(/Ð/g, 'Đ').trim();
    const key = legacyKey(area);
    const pid = map.get(key) ?? null;
    const kind = key === 'ca nuoc' ? 'national' : REGION.test(key) ? 'region' : pid ? 'province' : 'unknown';
    out.push({ indicator_code: code, indicator_name: indName, area_kind: kind, legacy_area: area, legacy_area_key: key, province_id: kind === 'province' ? pid : null,
      year: per.year, period_label: c.coords[yearIdx]!.trim(), data_status: per.status, value: c.value, unit, source_url: tableUrl(t), source_updated: form.updated });
  }
  // Hai nhãn khác nhau cùng khoá (vd "Huế" và "Thừa Thiên - Huế" cùng năm) → bỏ cả hai, không chọn bừa.
  const count = new Map<string, number>();
  for (const r of out) { const k = `${r.indicator_code}|${r.legacy_area_key}|${r.year}`; count.set(k, (count.get(k) ?? 0) + 1); }
  const dup = [...count].filter(([, n]) => n > 1).map(([k]) => k);
  if (dup.length) {
    warnings.push(`${t.table}: bỏ ${dup.length} giá trị trùng khoá địa phương/năm (${dup.slice(0, 3).join('; ')})`);
    out.splice(0, out.length, ...out.filter((r) => count.get(`${r.indicator_code}|${r.legacy_area_key}|${r.year}`) === 1));
  }
  if (skippedSplit.size) warnings.push(`${t.table}: bỏ qua chỉ tiêu ${[...skippedSplit].join('; ')}`);
  const unknown = [...new Set(out.filter((r) => r.area_kind === 'unknown').map((r) => r.legacy_area))];
  if (unknown.length) warnings.push(`${t.table}: địa phương không đối chiếu được (giữ, không gắn tỉnh mới): ${unknown.join(', ')}`);
  return out;
}

async function fetchTable(ctx: SyncContext, t: NsoTable) {
  const url = tableUrl(t);
  const page = await ctx.fetcher.fetch(url, { rawName: `${t.table}-form.html`, timeoutMs: 120_000 });
  const form = parsePxForm(page.text);
  const body = new URLSearchParams(form.fields).toString();
  const r = await ctx.fetcher.fetch(new URL(form.action, url).toString(), {
    method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded' }, rawName: `${t.table}.json`, timeoutMs: 180_000,
  });
  return { form, cube: parseJsonStat(r.text) };
}

export const nsoProvinces: SyncAdapter = {
  id: 'nso-provinces',
  sourceId: SOURCE_ID,
  title: 'Thống kê theo địa phương — Cục Thống kê (PX-Web)',
  intervalHours: 24 * 7,
  async run(ctx) {
    const areas = (await ctx.db.query('SELECT province_id, province_name, merger_note FROM econ.admin_areas')).rows;
    const map = legacyMap(areas);
    const warnings: string[] = [];
    const rows: LegacyRow[] = [];
    const tables: Record<string, unknown>[] = [];
    for (const t of NSO_TABLES) {
      try {
        const { form, cube } = await fetchTable(ctx, t);
        const r = cubeRows(t, cube, form, map, warnings);
        rows.push(...r);
        tables.push({ table: t.table, name: cube.label, unit: form.unit, updated: form.updated, rows: r.length, latest: Math.max(0, ...r.map((x) => x.year)) });
      } catch (e) {
        // Một bảng lỗi (mạng chập chờn) không chặn các bảng khác; lần chạy sau thử lại.
        warnings.push(`${t.table}: ${(e as Error).message}`);
      }
    }
    if (!rows.length) throw new Error(`Không lấy được bảng nào: ${warnings.join(' | ')}`);
    const provinceRows = rows.filter((r) => r.area_kind === 'province');
    const mapped = new Set(provinceRows.map((r) => r.legacy_area_key));
    const missing = [...map.keys()].filter((k) => !mapped.has(k));
    const sha = stableHash(rows);
    const details = { tables, rows: rows.length, legacy_provinces_seen: mapped.size, legacy_provinces_missing: missing, warnings };
    if (sha === ctx.state.content_sha256) return { contentSha256: sha, unchanged: true, recordsSeen: rows.length, recordsWritten: 0, details };
    if (ctx.dryRun) return { contentSha256: sha, recordsSeen: rows.length, recordsWritten: 0, details };

    const collectedAt = new Date().toISOString();
    let written = 0;
    await withTx(ctx.db, ctx.actor, 'sync nso-provinces', async (c) => {
      for (const r of rows) {
        const res = await c.query(
          `INSERT INTO econ.legacy_area_stats (indicator_code, indicator_name, area_kind, legacy_area, legacy_area_key, province_id, year, period_label,
             data_status, value, unit, source_id, source_url, source_updated, collected_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
           ON CONFLICT ON CONSTRAINT legacy_area_stats_uniq DO UPDATE SET
             indicator_name = EXCLUDED.indicator_name, area_kind = EXCLUDED.area_kind, legacy_area = EXCLUDED.legacy_area, province_id = EXCLUDED.province_id,
             period_label = EXCLUDED.period_label, data_status = EXCLUDED.data_status, value = EXCLUDED.value, unit = EXCLUDED.unit,
             source_url = EXCLUDED.source_url, source_updated = EXCLUDED.source_updated, collected_at = EXCLUDED.collected_at, updated_at = now()
           WHERE (econ.legacy_area_stats.value, econ.legacy_area_stats.period_label, econ.legacy_area_stats.unit, econ.legacy_area_stats.province_id, econ.legacy_area_stats.indicator_name)
             IS DISTINCT FROM (EXCLUDED.value, EXCLUDED.period_label, EXCLUDED.unit, EXCLUDED.province_id, EXCLUDED.indicator_name)`,
          [r.indicator_code, r.indicator_name, r.area_kind, r.legacy_area, r.legacy_area_key, r.province_id, r.year, r.period_label,
           r.data_status, r.value, r.unit, SOURCE_ID, r.source_url, r.source_updated, collectedAt]);
        written += res.rowCount ?? 0;
      }
      await c.query(`UPDATE econ.sources SET last_accessed_at = now() WHERE source_id = $1`, [SOURCE_ID]);
    });
    return { contentSha256: sha, recordsSeen: rows.length, recordsWritten: written, message: `${tables.length}/${NSO_TABLES.length} bảng, ${rows.length} giá trị, ${written} mới/đổi`, details };
  },
};
