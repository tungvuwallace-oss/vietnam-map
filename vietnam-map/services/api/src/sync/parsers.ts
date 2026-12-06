// Bộ đọc thuần (không mạng, không DB) cho từng nguồn — có test riêng với dữ liệu mẫu.
// Nguyên tắc: chỉ trích đúng những gì nguồn ghi; thiếu thì để trống, không suy diễn.

import { createHash } from 'node:crypto';
import { normalizeName } from '@vnmap/core';

export function stableHash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decodeHtml(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}
const stripTags = (s: string) => decodeHtml(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** "9.324 chủ thể" → {value: 9324, unit: "chủ thể"}; "85,3%" → {85.3, "%"}; không có số → null. */
export function parseVnNumber(text: string): { value: number; unit: string } | null {
  const m = text.trim().match(/^(-?[\d.]+(?:,\d+)?)\s*(.*)$/);
  if (!m) return null;
  const n = Number(m[1]!.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? { value: n, unit: m[2]!.trim() } : null;
}

/** "17/11/2026" → "2026-11-17" (kiểm tra ngày có thật). */
export function parseVnDate(text: string): string | null {
  const m = text.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

// ───────────── mtqg.gov.vn — chỉ tiêu CTMTQG theo tỉnh ─────────────

export interface MtqgIndicator {
  code: string;
  name: string;
  asOf: string | null;          // "Số liệu cập nhật đến dd/mm/yyyy"
  period: string | null;        // "Năm 2026"
  national: { value: number; unit: string } | null;
  provinces: Array<{ sourceCode: string; name: string; label: string; value: number; unit: string }>;
}

export function parseMtqgIndicator(html: string): MtqgIndicator | null {
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  const codeM = h1?.[1]?.match(/<code[^>]*>\s*([A-Z]+-[A-Z0-9]+)\s*<\/code>/);
  if (!h1 || !codeM) return null;
  const code = codeM[1]!;
  const name = stripTags(h1[1]!.replace(/<code[\s\S]*?<\/code>/, ''));
  const asOf = parseVnDate(html.match(/Số liệu cập nhật đến\s*([\d/]+)/)?.[1] ?? '');

  let national: MtqgIndicator['national'] = null;
  let period: string | null = null;
  const nb = html.match(/lv-nb__ten">\s*Cả nước\s*<\/span>\s*<b[^>]*>([\s\S]*?)<\/b>(?:\s*<span class="lv-nb__ky">([\s\S]*?)<\/span>)?/);
  if (nb) {
    national = parseVnNumber(stripTags(nb[1]!));
    const p = stripTags(nb[2] ?? '').match(/Năm\s+(\d{4})/);
    period = p ? p[1]! : null;
  }

  const provinces: MtqgIndicator['provinces'] = [];
  const re = /<li class="ctt-dong"[^>]*data-ma="([^"]*)"[^>]*data-ten="([^"]*)"[^>]*>([\s\S]*?)<\/li>/g;
  for (const m of html.matchAll(re)) {
    const label = stripTags(m[3]!.match(/class="ctt-dong__ten"[^>]*>([\s\S]*?)<\/a>/)?.[1] ?? '');
    const v = parseVnNumber(stripTags(m[3]!.match(/class="ctt-dong__so[^"]*"[^>]*>([\s\S]*?)<\/b>/)?.[1] ?? ''));
    if (!v) continue; // "Chưa có số" … không ghi
    provinces.push({ sourceCode: m[1]!, name: decodeHtml(m[2]!), label, value: v.value, unit: v.unit });
  }
  return { code, name, asOf, period, national, provinces };
}

/** Danh sách mã chỉ tiêu có trên trang (menu chọn chỉ tiêu), lọc theo tiền tố. */
export function listMtqgIndicatorCodes(html: string, prefix: string): string[] {
  const codes = new Set<string>();
  for (const m of html.matchAll(/chi-tieu\/([A-Z]+-[A-Z0-9]+)/g)) if (m[1]!.startsWith(prefix)) codes.add(m[1]!);
  return [...codes].sort();
}

// ───────────── investvietnam.gov.vn — danh sách KCN trên bản đồ ─────────────

export type IndustrialKind =
  | { kind: 'industrial_parks'; park_type: 'industrial_park' | 'export_processing_zone' | 'high_tech_park' | 'economic_zone' | 'other' }
  | { kind: 'industrial_clusters'; cluster_type: 'general' };

export interface InvestVietnamZone {
  id: string;
  title: string;
  lat: number | null;
  lng: number | null;
  link: string;
  provinceSlug: string | null;   // phần trước "---" trong đường dẫn, vd "bac-ninh"
  nameSlug: string;
}

export function parseInvestVietnamZones(body: string): InvestVietnamZone[] {
  const outer = JSON.parse(body);
  const list: any[] = typeof outer?.d === 'string' ? JSON.parse(outer.d) : Array.isArray(outer) ? outer : [];
  return list.map((z) => {
    const lat = Number(z.lat), lng = Number(z.lng);
    const ok = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)
      && lat >= 8 && lat <= 23.6 && lng >= 102 && lng <= 117.5;
    const slug = decodeURIComponent(String(z.link ?? '').split('/').pop() ?? '').replace(/\.html$/, '');
    const parts = slug.split('---');
    return {
      id: String(z.id), title: String(z.title ?? '').trim(),
      lat: ok ? lat : null, lng: ok ? lng : null, link: String(z.link ?? ''),
      provinceSlug: parts.length > 1 ? parts[0]! : null,
      nameSlug: parts.length > 1 ? parts.slice(1).join('---') : slug,
    };
  }).filter((z) => z.title && z.link);
}

/** Bỏ phần mở đầu kiểu "Thông tin chung (về)" mà cổng thông tin gắn vào tiêu đề trang; không sửa gì khác. */
export function cleanZoneTitle(title: string): string {
  return title.replace(/^\s*Thông tin chung\s+(về\s+)?/i, '').trim().replace(/^./, (c) => c.toUpperCase());
}

export function classifyIndustrialTitle(title: string): IndustrialKind {
  const n = normalizeName(cleanZoneTitle(title));
  if (/^(ccn|cum cong nghiep)\b/.test(n)) return { kind: 'industrial_clusters', cluster_type: 'general' };
  if (/^(kcx|khu che xuat)\b/.test(n)) return { kind: 'industrial_parks', park_type: 'export_processing_zone' };
  if (/^khu cong nghe cao\b/.test(n)) return { kind: 'industrial_parks', park_type: 'high_tech_park' };
  if (/^(kkt|khu kinh te)\b/.test(n)) return { kind: 'industrial_parks', park_type: 'economic_zone' };
  if (/^(kcn|khu cong nghiep)\b/.test(n)) return { kind: 'industrial_parks', park_type: 'industrial_park' };
  return { kind: 'industrial_parks', park_type: 'other' };
}

/** Lõi tên khu dùng để ghép bản các ngôn ngữ / các nguồn: bỏ loại hình (KCN, IZ, Industrial Park…). */
export function zoneCoreKey(nameOrSlug: string): string {
  return normalizeName(nameOrSlug.replace(/-/g, ' '))
    .replace(/\b(khu cong nghiep|cum cong nghiep|khu che xuat|khu kinh te|khu cong nghe cao|kcn|ccn|kcx|kkt|industrial (zone|park|cluster|estate)|export processing zone|economic zone|hi ?tech park|iz|ip|epz)\b/g, ' ')
    .replace(/\b(va|and)\b/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

/** Ghép bản ngôn ngữ khác với bản tiếng Việt: cùng tỉnh (slug) + cùng lõi tên, và chỉ khi khớp DUY NHẤT. */
export function pairZoneTranslations(vi: InvestVietnamZone[], other: InvestVietnamZone[]): Map<string, InvestVietnamZone> {
  const key = (z: InvestVietnamZone) => `${zoneCoreKey(z.provinceSlug ?? '')}|${zoneCoreKey(z.nameSlug)}`;
  const count = (list: InvestVietnamZone[]) => {
    const m = new Map<string, InvestVietnamZone[]>();
    for (const z of list) { const k = key(z); if (!k.endsWith('|')) m.set(k, [...(m.get(k) ?? []), z]); }
    return m;
  };
  const a = count(vi), b = count(other);
  const out = new Map<string, InvestVietnamZone>();
  for (const [k, vs] of a) {
    const os = b.get(k);
    if (vs.length === 1 && os?.length === 1) out.set(vs[0]!.id, os[0]!);
  }
  return out;
}

// ───────────── Wikidata SPARQL ─────────────

export interface WikidataItem {
  qid: string;
  labels: Partial<Record<'vi' | 'en' | 'zh' | 'ja' | 'ko', string>>;
  coord: { lat: number; lng: number } | null;
  parentQid?: string;
}

/** Gom kết quả SPARQL (một dòng / tổ hợp OPTIONAL) theo QID; zh ưu tiên zh-cn → zh-hans → zh. */
export function parseWikidataBindings(body: string): WikidataItem[] {
  const rows: any[] = JSON.parse(body)?.results?.bindings ?? [];
  const items = new Map<string, WikidataItem & { zhRank: number }>();
  const zhRank: Record<string, number> = { zh_cn: 3, zh_hans: 2, zh: 1 };
  for (const r of rows) {
    const qid = String(r.item?.value ?? '').split('/').pop()!;
    if (!/^Q\d+$/.test(qid)) continue;
    const it = items.get(qid) ?? { qid, labels: {}, coord: null, zhRank: 0 };
    for (const l of ['vi', 'en', 'ja', 'ko'] as const) if (r[l]?.value && !it.labels[l]) it.labels[l] = r[l].value;
    for (const [k, rank] of Object.entries(zhRank)) {
      if (r[k]?.value && rank > it.zhRank) { it.labels.zh = r[k].value; it.zhRank = rank; }
    }
    const pt = String(r.coord?.value ?? '').match(/Point\(([-\d.]+) ([-\d.]+)\)/);
    if (pt && !it.coord) it.coord = { lng: Number(pt[1]), lat: Number(pt[2]) };
    if (r.parent?.value && !it.parentQid) it.parentQid = String(r.parent.value).split('/').pop();
    items.set(qid, it);
  }
  return [...items.values()].map(({ zhRank: _, ...x }) => x);
}

// ───────────── OpenStreetMap / Overpass ─────────────

export interface OsmCandidate {
  key: string;                 // way/123
  name: string | null;
  tags: Record<string, string>;
  lat: number | null;
  lng: number | null;
}

export function parseOverpass(body: string): OsmCandidate[] {
  const els: any[] = JSON.parse(body)?.elements ?? [];
  return els.filter((e) => e.tags).map((e) => {
    const c = e.center ?? (e.lat !== undefined ? { lat: e.lat, lon: e.lon } : null);
    return { key: `${e.type}/${e.id}`, name: e.tags.name ?? null, tags: e.tags, lat: c?.lat ?? null, lng: c?.lon ?? null };
  });
}

// ---- Wikidata qua trang HTML của mục (/wiki/Q…), là đường robots.txt cho phép; /sparql, /w/api.php và
// Special:EntityData bị robots.txt cấm. Dữ liệu CC0.

const htmlUnescape = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'");

export interface WikidataStatementValue { qid: string; label: string; rank: 'preferred' | 'normal' | 'deprecated'; qualifiers: string[] }

/** Các giá trị (mục Q) của một thuộc tính trên trang mục, kèm hạng và danh sách thuộc tính bổ nghĩa (vd P582 = ngày kết thúc). */
export function parseWikidataItemStatements(html: string, property: string): WikidataStatementValue[] {
  const start = html.indexOf(`<div class="wikibase-statementgroupview" id="${property}"`);
  if (start < 0) return [];
  const next = html.indexOf('<div class="wikibase-statementgroupview" id="P', start + 20);
  const block = html.slice(start, next < 0 ? undefined : next);
  const out: WikidataStatementValue[] = [];
  for (const st of block.split(/<div id="[^"]+" class="wikibase-statementview /).slice(1)) {
    const rank = (st.match(/^[^"]*\bwb-(preferred|normal|deprecated)\b/)?.[1] ?? 'normal') as WikidataStatementValue['rank'];
    const [main, rest = ''] = st.split('wikibase-statementview-qualifiers');
    const v = main!.match(/<a title="(Q\d+)" href="\/wiki\/Q\d+">([^<]*)<\/a>/);
    if (!v) continue; // giá trị "không rõ"/"không có"
    const quals = rest.split('wikibase-statementview-references-container')[0] ?? '';
    out.push({ qid: v[1]!, label: htmlUnescape(v[2]!), rank, qualifiers: [...new Set([...quals.matchAll(/Property:(P\d+)/g)].map((m) => m[1]!))] });
  }
  return out;
}

/**
 * Nhãn của đúng ngôn ngữ `lang` trên trang mục (mở bằng ?uselang=lang). Bỏ hàng "mul" và hàng rỗng (chữ giữ chỗ
 * "No label defined" / "没有定义标签"), không dùng nhãn của ngôn ngữ dự phòng. Trả null nếu không có.
 */
export function parseWikidataLabel(html: string, lang: string): string | null {
  const re = /<tr class="wikibase-entitytermsforlanguageview wikibase-entitytermsforlanguageview-([A-Za-z-]+)"[^>]*>([\s\S]*?)<\/tr>/g;
  for (const m of html.matchAll(re)) {
    if (m[1] !== lang) continue;
    const lv = m[2]!.match(/<div class="(wikibase-labelview[^"]*)"[^>]*\blang="([A-Za-z-]+)"[^>]*>\s*<div class="wikibase-labelview-container">\s*<span class="wikibase-labelview-text">([^<]*)<\/span>/);
    if (!lv || /\bwb-empty\b/.test(lv[1]!) || lv[2] !== lang) return null;
    const text = htmlUnescape(lv[3]!).trim();
    return text || null;
  }
  return null;
}
