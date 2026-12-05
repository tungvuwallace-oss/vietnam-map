// Bộ đọc danh sách sản phẩm OCOP do cổng dữ liệu mở cấp tỉnh công bố (thuần: không mạng, không DB).
// Nguyên tắc: chỉ trích đúng những gì nguồn ghi; thiếu thì để trống.
// Tối thiểu hoá dữ liệu cá nhân: KHÔNG đọc cột "Người đại diện" và "Điện thoại" (thường là số di động cá nhân của chủ hộ).

import { unzipSync, strFromU8 } from 'fflate';
import { decodeHtml } from './parsers.ts';

// ───────────────────────── XLSX tối giản ─────────────────────────

export interface XlsxCell { value: string | null; formula: string | null }

const xmlText = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/g, '&');

function colIndex(ref: string): number {
  const letters = ref.match(/^[A-Z]+/)?.[0] ?? 'A';
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Đọc sheet đầu tiên của file XLSX thành mảng dòng (chỉ số dòng = số dòng Excel − 1). Không đánh giá công thức. */
export function readXlsxFirstSheet(bytes: Uint8Array): { sheetName: string; rows: XlsxCell[][] } {
  const files = unzipSync(bytes, { filter: (f) => f.name.startsWith('xl/') && f.name.endsWith('.xml') || f.name.endsWith('.rels') });
  const get = (name: string) => (files[name] ? strFromU8(files[name]!) : null);
  const workbook = get('xl/workbook.xml');
  if (!workbook) throw new Error('Không phải file XLSX hợp lệ (thiếu xl/workbook.xml)');
  const sheet = workbook.match(/<sheet\b[^>]*\bname="([^"]*)"[^>]*\br:id="([^"]+)"/) ?? workbook.match(/<sheet\b[^>]*\br:id="([^"]+)"[^>]*\bname="([^"]*)"/);
  let sheetName = 'Sheet1', target = 'worksheets/sheet1.xml';
  if (sheet) {
    const [name, rid] = /\bname="/.test(sheet[0].split('r:id')[0]!) ? [sheet[1]!, sheet[2]!] : [sheet[2]!, sheet[1]!];
    sheetName = xmlText(name);
    const rel = get('xl/_rels/workbook.xml.rels')?.match(new RegExp(`<Relationship\\b[^>]*\\bId="${rid}"[^>]*\\bTarget="([^"]+)"`))
      ?? get('xl/_rels/workbook.xml.rels')?.match(new RegExp(`<Relationship\\b[^>]*\\bTarget="([^"]+)"[^>]*\\bId="${rid}"`));
    if (rel) target = rel[1]!.replace(/^\/?xl\//, '').replace(/^\//, '');
  }
  const xml = get(`xl/${target}`);
  if (!xml) throw new Error(`File XLSX thiếu sheet ${target}`);
  const shared: string[] = [];
  const ss = get('xl/sharedStrings.xml');
  if (ss) for (const si of ss.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
    shared.push([...si[1]!.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => xmlText(t[1]!)).join(''));
  }
  const rows: XlsxCell[][] = [];
  for (const row of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const r = Number(row[1]!.match(/\br="(\d+)"/)?.[1]) - 1;
    if (!Number.isInteger(r) || r < 0 || !row[2]) continue;
    const cells: XlsxCell[] = [];
    for (const c of row[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1]!;
      const ref = attrs.match(/\br="([A-Z]+\d+)"/)?.[1];
      if (!ref) continue;
      const type = attrs.match(/\bt="(\w+)"/)?.[1];
      const body = c[2] ?? '';
      const f = body.match(/<f\b[^>]*>([\s\S]*?)<\/f>/)?.[1];
      const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let value: string | null = null;
      if (type === 's' && v !== undefined) value = shared[Number(v)] ?? null;
      else if (type === 'inlineStr') value = [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => xmlText(t[1]!)).join('');
      else if (v !== undefined) value = xmlText(v);
      cells[colIndex(ref)] = { value: value === '' ? null : value, formula: f ? `=${xmlText(f)}` : null };
    }
    rows[r] = cells;
  }
  return { sheetName, rows };
}

/** Số ngày kiểu Excel (hệ 1900) → YYYY-MM-DD. */
export function excelSerialToDate(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 20000 || serial > 80000) return null;
  return new Date(Date.UTC(1899, 11, 30) + Math.round(serial) * 86_400_000).toISOString().slice(0, 10);
}

/** "22/09/2023", "2023-09-22", số Excel → YYYY-MM-DD; không đọc được → null. */
export function parseVnDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (/^\d+(\.\d+)?$/.test(s)) return excelSerialToDate(Number(s));
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return validDate(+m[3]!, +m[2]!, +m[1]!);
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return validDate(+m[1]!, +m[2]!, +m[3]!);
  return null;
}
function validDate(y: number, mo: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? dt.toISOString().slice(0, 10) : null;
}

const norm = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();
const key = (s: string) => norm(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');

export type OcopEntityType = 'enterprise' | 'cooperative' | 'cooperative_group' | 'household_business' | 'production_establishment' | 'other';

/** Loại hình theo cột "Loại hình" của nguồn; nếu nguồn không có cột này thì theo tiền tố tên pháp lý ("Hộ kinh doanh…", "HTX…"). */
export function entityTypeOf(kind: string | null, name: string): OcopEntityType {
  const k = key(kind ?? '');
  if (k) {
    if (/^ho\b|ho sxkd|ho kinh doanh|ho san xuat/.test(k)) return 'household_business';
    if (/to hop tac/.test(k)) return 'cooperative_group';
    if (/hop tac xa|^htx/.test(k)) return 'cooperative';
    if (/doanh nghiep|cong ty/.test(k)) return 'enterprise';
    if (/co so/.test(k)) return 'production_establishment';
    return 'other';
  }
  const n = key(name);
  if (/^ho (kinh doanh|san xuat|sxkd|ca the)\b/.test(n)) return 'household_business';
  if (/^to hop tac\b|^tht\b/.test(n)) return 'cooperative_group';
  if (/^(hop tac xa|htx)\b/.test(n)) return 'cooperative';
  if (/^(cong ty|cty|doanh nghiep tu nhan|dntn)\b/.test(n)) return 'enterprise';
  if (/^co so\b/.test(n)) return 'production_establishment';
  return 'other';
}

/** "3 sao", "4 *", "5★" → 3..5; khác → null. */
export function starOf(raw: string | null): number | null {
  const m = (raw ?? '').match(/([345])\s*(sao|\*|★)/i) ?? (raw ?? '').trim().match(/^([345])$/);
  return m ? Number(m[1]) : null;
}

// ───────────────────────── Thanh Hoá (XLSX trên CKAN) ─────────────────────────

export interface LocalOcopRecord {
  product_name: string;
  product_group: string | null;
  star_rating: number | null;
  decision_no: string | null;
  recognition_date: string | null;
  /** Năm công nhận khi nguồn chỉ ghi năm (Sơn La). */
  recognition_year: number | null;
  issuer: string | null;
  /** Năm hết hạn theo nguồn (Thanh Hoá) — không phải ngày. */
  expiry_year: number | null;
  /** Ngày hết hạn khi chính văn bản nguồn quy định thời hạn (vd quyết định: "36 tháng kể từ ngày hiệu lực"). */
  valid_until?: string | null;
  /** valid / expired / unknown theo phần/trạng thái mà nguồn ghi. */
  status: 'valid' | 'expired' | 'unknown';
  entity_name: string;
  entity_type: OcopEntityType;
  commune: string | null;
  address: string | null;
  source_product_code: string | null;
  source_row: number;
}

const TH_HEADERS: Record<string, keyof LocalOcopRecord | 'tt'> = {
  'tt': 'tt', 'ten san pham': 'product_name', 'so qd': 'decision_no', 'ngay qd': 'recognition_date', 'nam het han': 'expiry_year',
  'don vi ban hanh': 'issuer', 'xep hang': 'star_rating', 'nhom': 'product_group', 'ten chu the': 'entity_name',
  'loai hinh': 'entity_type', 'xa, phuong': 'commune',
};

export interface ThanhHoaParse { asOf: string | null; records: LocalOcopRecord[]; skipped: Array<{ row: number; reason: string }> }

export function parseThanhHoaOcop(rows: XlsxCell[][]): ThanhHoaParse {
  const text = (c?: XlsxCell) => (c?.value != null ? norm(c.value) : '');
  let asOf: string | null = null;
  let headerRow = -1;
  const col: Partial<Record<string, number>> = {};
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const r = rows[i] ?? [];
    const joined = r.map((c) => text(c)).join(' ');
    const m = joined.match(/tính đến\s*(\d{1,2}\/\d{1,2}\/\d{4})/i);
    if (m) asOf = parseVnDate(m[1]);
    const keys = r.map((c) => key(text(c)));
    if (keys.includes('ten san pham') && keys.includes('ten chu the')) {
      headerRow = i;
      keys.forEach((k, j) => { const f = TH_HEADERS[k]; if (f) col[f] = j; });
      break;
    }
  }
  if (headerRow < 0) throw new Error('Không tìm thấy dòng tiêu đề (cần cột "Tên Sản Phẩm" và "Tên chủ thể") — cấu trúc file đã đổi');
  for (const need of ['product_name', 'entity_name', 'decision_no']) if (col[need] === undefined) throw new Error(`File thiếu cột ${need}`);

  const records: LocalOcopRecord[] = [];
  const skipped: ThanhHoaParse['skipped'] = [];
  let section: LocalOcopRecord['status'] = 'unknown';
  for (let i = headerRow + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r) continue;
    const first = text(r[col.tt ?? 0]);
    if (/^[IVX]+\.\s/.test(first)) {
      const k = key(first);
      section = /con thoi han|con hieu luc/.test(k) ? 'valid' : /het thoi han|het han|het hieu luc/.test(k) ? 'expired' : 'unknown';
      continue;
    }
    if (!/^\d+(\.0)?$/.test(first)) continue;
    const at = (f: string) => (col[f] !== undefined ? r[col[f]!] : undefined);
    const product = text(at('product_name'));
    const entity = text(at('entity_name'));
    if (!product || !entity) { skipped.push({ row: i + 1, reason: 'thiếu tên sản phẩm hoặc tên chủ thể' }); continue; }
    const recognition = parseVnDate(text(at('recognition_date')) || null);
    // "Năm hết hạn": số, hoặc công thức đúng dạng =YEAR(<ô ngày QĐ>)+3 của chính nguồn → tính lại đúng công thức đó.
    const expCell = at('expiry_year');
    let expiry: number | null = null;
    if (expCell?.value && /^\d{4}(\.0)?$/.test(expCell.value.trim())) expiry = Number(expCell.value.trim().slice(0, 4));
    else if (expCell?.formula && recognition) {
      const fm = expCell.formula.replace(/\s/g, '').match(/^=YEAR\([A-Z]+\d+\)\+(\d)$/i);
      if (fm) expiry = Number(recognition.slice(0, 4)) + Number(fm[1]);
    }
    records.push({
      product_name: product,
      product_group: text(at('product_group')) || null,
      star_rating: starOf(text(at('star_rating')) || null),
      decision_no: text(at('decision_no')) || null,
      recognition_date: recognition,
      recognition_year: recognition ? Number(recognition.slice(0, 4)) : null,
      issuer: text(at('issuer')) || null,
      expiry_year: expiry,
      status: section,
      entity_name: entity,
      entity_type: entityTypeOf(text(at('entity_type')) || null, entity),
      commune: text(at('commune')) || null,
      address: null,
      source_product_code: null,
      source_row: i + 1,
    });
  }
  return { asOf, records, skipped };
}

// ───────────────────────── Sơn La (bảng HTML công khai có phân trang) ─────────────────────────

export interface SonLaPage { records: LocalOcopRecord[]; lastPage: number; updatedAt: string | null }

export function parseSonLaOcopPage(html: string, pageNo = 1): SonLaPage {
  const table = html.match(/<table[\s\S]*?<\/table>/)?.[0];
  if (!table) throw new Error('Trang không có bảng dữ liệu — cấu trúc đã đổi');
  const cellsOf = (tr: string) => [...tr.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((m) => norm(decodeHtml(m[1]!.replace(/<[^>]+>/g, ' '))));
  const trs = [...table.matchAll(/<tr[\s\S]*?<\/tr>/g)].map((m) => m[0]);
  const header = cellsOf(trs[0] ?? '').map(key);
  const idx = (name: string) => header.indexOf(name);
  const c = { addr: idx('don vi hanh chinh'), year: idx('thoi gian'), code: idx('ma san pham'), name: idx('ten san pham'),
    rank: idx('xep hang'), entity: idx('chu the san xuat kinh doanh'), status: idx('trang thai') };
  if (c.name < 0 || c.entity < 0) throw new Error('Bảng thiếu cột "Tên sản phẩm" hoặc "Chủ thể sản xuất kinh doanh" — cấu trúc đã đổi');
  const records: LocalOcopRecord[] = [];
  trs.slice(1).forEach((tr, i) => {
    const cells = cellsOf(tr);
    const name = cells[c.name] ?? '';
    const entity = cells[c.entity] ?? '';
    if (!name || !entity) return;
    const addr = cells[c.addr] || null;
    const st = key(cells[c.status] ?? '');
    const year = Number((cells[c.year] ?? '').match(/\b(20\d{2})\b/)?.[1]);
    const commune = addr?.match(/(?:^|,)\s*((?:xã|phường|thị trấn|đặc khu)\s+[^,]+?)\s*,\s*tỉnh\s+[^,]+$/i)?.[1] ?? null;
    records.push({
      product_name: name,
      product_group: null,
      star_rating: starOf(cells[c.rank] ?? null),
      decision_no: null,
      recognition_date: null,
      recognition_year: Number.isInteger(year) && year > 2000 ? year : null,
      issuer: null,
      expiry_year: null,
      status: /con thoi han|con hieu luc/.test(st) ? 'valid' : /het thoi han|het han|het hieu luc/.test(st) ? 'expired' : 'unknown',
      entity_name: entity,
      entity_type: entityTypeOf(null, entity),
      commune: commune ? commune[0]!.toUpperCase() + commune.slice(1) : null,
      address: addr,
      source_product_code: cells[c.code] || null,
      source_row: (pageNo - 1) * 1000 + i + 1,
    });
  });
  const pages = [...html.matchAll(/[?&]page=(\d+)/g)].map((m) => Number(m[1]));
  const upd = html.match(/Ngày cập nhật:[\s\S]{0,400}?(\d{1,2}\/\d{1,2}\/\d{4})/);
  return { records, lastPage: Math.max(pageNo, ...pages), updatedAt: upd ? parseVnDate(upd[1]) : null };
}
