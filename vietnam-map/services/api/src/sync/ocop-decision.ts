// Phụ lục danh sách sản phẩm trong QUYẾT ĐỊNH công nhận OCOP của UBND tỉnh (văn bản hành chính, công bố trên cổng
// thông tin điện tử của tỉnh). Văn bản hành chính không thuộc đối tượng bảo hộ quyền tác giả (Luật SHTT, Điều 15);
// tên, số sao, số quyết định là thông tin sự kiện. Vẫn tuân robots.txt, ghi nguồn, không lấy dữ liệu cá nhân.
//
// Bảng lấy từ PDF có lớp chữ qua scripts/pdf_tables.py (pdfplumber, theo đường kẻ). Ô gộp (một chủ thể nhiều sản
// phẩm) trả về null → điền xuống trong cùng mục. Không OCR. Kiểm tra số sản phẩm theo từng mục ("…: 09 sản phẩm")
// và tổng số mà quyết định nêu; lệch là dừng, không xuất bản.

import { execFile } from 'node:child_process';
import { writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { entityTypeOf, starOf, type LocalOcopRecord } from './ocop-local.ts';

const run = promisify(execFile);
const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scripts/pdf_tables.py');

export type PdfTables = { pages: Array<{ page: number; chars: number; tables: Array<Array<Array<string | null>>> }> };

/** Chạy trích bảng PDF. Lỗi thiếu Python/pdfplumber báo rõ để người vận hành cài đặt. */
export async function extractPdfTables(bytes: Uint8Array): Promise<PdfTables> {
  const dir = await mkdtemp(path.join(tmpdir(), 'vnmap-pdf-'));
  const file = path.join(dir, 'doc.pdf');
  try {
    await writeFile(file, bytes);
    const { stdout } = await run(process.env.PYTHON ?? 'python3', ['-I', SCRIPT, file], { timeout: 120_000, maxBuffer: 64 * 1024 * 1024 });
    return JSON.parse(stdout) as PdfTables;
  } catch (e: any) {
    if (e.code === 3 || /pdfplumber/.test(e.stderr ?? '')) throw new Error('Thiếu pdfplumber: pip install -r services/api/scripts/requirements.txt');
    if (e.code === 'ENOENT') throw new Error('Không tìm thấy python3 để trích bảng PDF');
    throw e;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const key = (s: string | null | undefined) => clean(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');

type Col = 'tt' | 'product' | 'entity' | 'address' | 'star' | 'note';
function headerMap(row: Array<string | null>): Partial<Record<Col, number>> | null {
  const m: Partial<Record<Col, number>> = {};
  row.forEach((c, i) => {
    const k = key(c);
    if (k === 'tt' || k === 'stt') m.tt = i;
    else if (/ten san pham/.test(k)) m.product = i;
    else if (/chu the|to chuc|co so san xuat/.test(k) && m.entity === undefined) m.entity = i;
    else if (/dia chi|xa\/phuong|dia ban/.test(k)) m.address = i;
    else if (/hang sao|xep hang|so sao/.test(k)) m.star = i;
    else if (/ghi chu/.test(k)) m.note = i;
  });
  return m.product !== undefined && m.entity !== undefined && m.star !== undefined ? m : null;
}

export interface DecisionMeta {
  decision_no: string;
  decision_date: string; // YYYY-MM-DD
  valid_until: string;   // theo điều khoản thời hạn của chính quyết định
  issuer: string;
  /** Tổng số sản phẩm quyết định nêu ở Điều 1 (người nhập registry đọc từ văn bản). */
  expected_products: number;
}

export interface DecisionParse { records: LocalOcopRecord[]; sections: Array<{ title: string; stated: number | null; found: number }>; problems: string[] }

export function parseOcopDecisionTables(t: PdfTables, meta: DecisionMeta): DecisionParse {
  const records: LocalOcopRecord[] = [];
  const sections: DecisionParse['sections'] = [];
  const problems: string[] = [];
  let cols: Partial<Record<Col, number>> | null = null;
  let entity: string | null = null, address: string | null = null;
  let rowNo = 0;
  for (const pg of t.pages) {
    for (const table of pg.tables) {
      for (const row of table) {
        rowNo++;
        const hm = headerMap(row);
        if (hm) { cols = hm; continue; } // tiêu đề bảng (lặp lại mỗi trang)
        if (!cols) continue;              // bảng không phải phụ lục (thân quyết định)
        const cell = (c: Col) => (cols![c] === undefined ? undefined : row[cols![c]!]);
        const product = clean(cell('product'));
        const star = starOf(clean(cell('star')));
        // Dòng mục: "Sản phẩm đánh giá, phân hạng lần đầu: 09 sản phẩm." — các ô khác gộp/trống.
        if (product && star === null && cell('entity') == null) {
          const m = key(product).match(/(\d+)\s*san pham/);
          sections.push({ title: product, stated: m ? Number(m[1]) : null, found: 0 });
          entity = null; address = null;
          continue;
        }
        if (!product) continue;
        if (cell('entity') != null) { entity = clean(cell('entity')); address = clean(cell('address')) || null; }
        else if (cell('address') != null && clean(cell('address'))) address = clean(cell('address'));
        if (!entity) { problems.push(`Dòng ${rowNo}: không xác định được chủ thể của "${product}"`); continue; }
        if (star === null) { problems.push(`Dòng ${rowNo}: không đọc được hạng sao của "${product}"`); continue; }
        if (sections.length) sections[sections.length - 1]!.found++;
        records.push({
          product_name: product, product_group: null, star_rating: star,
          decision_no: meta.decision_no, recognition_date: meta.decision_date, recognition_year: null,
          issuer: meta.issuer, expiry_year: null, valid_until: meta.valid_until, status: 'valid',
          entity_name: entity, entity_type: entityTypeOf(null, entity), commune: address, address,
          source_product_code: null, source_row: rowNo,
        });
      }
    }
  }
  for (const s of sections) if (s.stated !== null && s.stated !== s.found) problems.push(`Mục "${s.title}": văn bản ghi ${s.stated}, đọc được ${s.found}`);
  if (records.length !== meta.expected_products) problems.push(`Quyết định nêu ${meta.expected_products} sản phẩm, đọc được ${records.length}`);
  if (!records.length && t.pages.every((p) => p.chars === 0)) problems.push('PDF không có lớp chữ (bản scan) — không OCR');
  return { records, sections, problems };
}
