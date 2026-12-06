// Danh sách sản phẩm OCOP do cổng dữ liệu mở cấp tỉnh công bố → econ.ocop_entities + econ.ocop_products
// (qua quy trình nạp chuẩn: staging → kiểm tra → phát hiện trùng → xuất bản; bản đã xác minh không bị ghi đè).
//
// Giấy phép: các bộ dữ liệu không ghi giấy phép riêng. Ngày 05/12/2026 chủ dự án quyết định coi dữ liệu trên cổng
// dữ liệu mở của tỉnh là "dữ liệu mở" (NĐ 47/2020/NĐ-CP: được tự do truy cập, sử dụng, chia sẻ) và dùng có ghi nguồn.
// Người vận hành có thể tắt bằng econ.sources.redistribution_allowed = false (khi đó chỉ nạp staging).
//
// Không có toạ độ → chủ thể không thành điểm trên bản đồ (chỉ hiện ở trang tỉnh, tìm kiếm, thẻ chi tiết).
// Không lưu tên người đại diện hay số điện thoại (dữ liệu cá nhân).

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toCsv, matchProvince, ECON_SCHEMAS } from '@vnmap/core';
import { stageCsv, publishBatch } from '../../econ/importer.ts';
import { readXlsxFirstSheet, parseThanhHoaOcop, parseSonLaOcopPage, type LocalOcopRecord } from '../ocop-local.ts';
import { stableHash } from '../parsers.ts';
import { extractPdfTables, parseOcopDecisionTables, type DecisionMeta } from '../ocop-decision.ts';
import { sourceAllowsRedistribution } from '../sources.ts';
import type { SyncAdapter, SyncContext, SyncOutcome } from '../types.ts';

const keyOf = (s: string | null) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
const h10 = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 10);

function addMonths(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1 + months, d));
  if (dt.getUTCDate() !== d) dt.setUTCDate(0); // 29/02 → 28/02
  return dt.toISOString().slice(0, 10);
}

interface Built { entities: Record<string, string>[]; products: Record<string, string>[]; duplicateRows: number; codeConflicts: number }

/** Ghép bản ghi nguồn thành chủ thể + sản phẩm. Chủ thể = cùng tên + cùng xã (không gộp khác xã; trùng tên khác xã để người duyệt xét). */
export function buildOcopRows(records: LocalOcopRecord[], o: {
  prefix: string; sourceId: string; sourceUrl: string; sourceTitle: string; province: string; collectedAt: string; asOf: string | null;
}): Built {
  const entities = new Map<string, Record<string, string>>();
  const products = new Map<string, Record<string, string>>();
  let dupRows = 0, codeConflicts = 0;
  const asOfNote = o.asOf ? `Theo danh sách nguồn cập nhật ${o.asOf.split('-').reverse().join('/')}.` : '';
  for (const r of records) {
    const eid = `OCOP-${o.prefix}-E-${h10(`${keyOf(r.entity_name)}|${keyOf(r.commune)}`)}`;
    if (!entities.has(eid)) {
      entities.set(eid, {
        id: eid, entity_type: r.entity_type, display_name: r.entity_name, legal_name: r.entity_name,
        province_name_current: o.province, commune_name_current: r.commune ?? '',
        address_source: r.address ?? r.commune ?? '', record_status: 'unknown',
        verification_status: 'unverified', source_id: o.sourceId, source_url: o.sourceUrl, source_title: o.sourceTitle,
        collected_at: o.collectedAt,
        verification_notes: [asOfNote, 'Nguồn không có toạ độ; chưa đối chiếu mã số thuế/đăng ký kinh doanh.'].filter(Boolean).join(' '),
      });
    }
    // valid_until: Bộ tiêu chí OCOP quy định kết quả công nhận có giá trị 36 tháng kể từ ngày quyết định.
    // Chỉ điền khi khớp "Năm hết hạn" mà chính nguồn ghi; lệch → để trống và ghi chú.
    let validUntil = '';
    const notes: string[] = [];
    if (r.valid_until) {
      validUntil = r.valid_until;
      notes.push('Thời hạn theo điều khoản của chính quyết định công nhận.');
    } else if (r.recognition_date && r.expiry_year) {
      const calc = addMonths(r.recognition_date, 36);
      if (Number(calc.slice(0, 4)) === r.expiry_year) validUntil = calc;
      else notes.push(`Năm hết hạn theo nguồn (${r.expiry_year}) không khớp 36 tháng từ ngày quyết định — chưa điền ngày hết hạn.`);
    } else if (r.expiry_year) notes.push(`Năm hết hạn theo nguồn: ${r.expiry_year}.`);
    if (r.recognition_year && !r.recognition_date) notes.push(`Năm công nhận theo nguồn: ${r.recognition_year}.`);
    if (r.issuer) notes.push(`Cơ quan ban hành: ${r.issuer}.`);
    if (r.source_product_code) notes.push(`Mã sản phẩm theo nguồn: ${r.source_product_code}.`);
    if (r.status !== 'unknown') notes.push(`Trạng thái theo nguồn: ${r.status === 'valid' ? 'còn thời hạn' : 'hết thời hạn'}.`);
    if (asOfNote) notes.push(asOfNote);
    let pid = r.source_product_code
      ? `OCOP-${o.prefix}-P-${r.source_product_code.replace(/[^\w-]+/g, '_')}`
      : `OCOP-${o.prefix}-P-${h10(`${keyOf(r.decision_no)}|${keyOf(r.product_name)}|${eid}`)}`;
    const prev = products.get(pid);
    if (prev) {
      // Dòng lặp y hệt trong nguồn → bỏ qua. Cùng mã nhưng khác sản phẩm/chủ thể → giữ cả hai, ghi chú để người duyệt xét.
      if (keyOf(prev.product_name!) === keyOf(r.product_name) && prev.entity_id === eid) { dupRows++; continue; }
      const note = `Nguồn dùng cùng mã sản phẩm ${r.source_product_code ?? ''} cho sản phẩm khác — cần đối chiếu.`;
      if (!prev.verification_notes!.includes(note)) prev.verification_notes = `${note} ${prev.verification_notes}`;
      notes.unshift(note);
      pid = `${pid}-${h10(`${keyOf(r.product_name)}|${eid}`).slice(0, 6)}`;
      if (products.has(pid)) { dupRows++; continue; }
      codeConflicts++;
    }
    products.set(pid, {
      id: pid, entity_id: eid, product_name: r.product_name, product_group: r.product_group ?? '',
      star_rating: r.star_rating ? String(r.star_rating) : '', recognition_decision_no: r.decision_no ?? '',
      recognition_date: r.recognition_date ?? '', valid_until: validUntil,
      certification_status: r.status, source_document_number: r.decision_no ?? '',
      verification_status: 'unverified', source_id: o.sourceId, source_url: o.sourceUrl, source_title: o.sourceTitle,
      collected_at: o.collectedAt, verification_notes: notes.join(' '),
    });
  }
  return { entities: [...entities.values()], products: [...products.values()], duplicateRows: dupRows, codeConflicts };
}

async function load(ctx: SyncContext, sourceId: string, prefix: string, built: Built, sha: string, seen: number, details: Record<string, unknown>): Promise<SyncOutcome> {
  if (sha === ctx.state.content_sha256) return { contentSha256: sha, unchanged: true, recordsSeen: seen, recordsWritten: 0 };
  details = { ...details, entities: built.entities.length, products: built.products.length, duplicate_rows_in_source: built.duplicateRows, product_code_conflicts: built.codeConflicts };
  if (ctx.dryRun) return { contentSha256: sha, recordsSeen: seen, recordsWritten: 0, details };
  const allowed = await sourceAllowsRedistribution(ctx.db, sourceId);
  const batchIds: number[] = [];
  let written = 0, invalid = 0, held = 0;
  for (const [kind, rows] of [['ocop_entities', built.entities], ['ocop_products', built.products]] as const) {
    if (!rows.length) continue;
    const headers = Object.keys(ECON_SCHEMAS[kind]).filter((h) => rows.some((r) => h in r));
    const staged = await stageCsv(ctx.db, { text: toCsv(headers, rows), fileName: `${prefix.toLowerCase()}-${kind}.csv`, kind, actor: ctx.actor, today: ctx.today });
    batchIds.push(staged.batchId);
    invalid += staged.invalid;
    if (allowed && staged.valid > 0) {
      const p = await publishBatch(ctx.db, staged.batchId, ctx.actor, { today: ctx.today });
      written += p.inserted + p.updated;
      held += p.heldForReview;
      invalid += p.failed;
    }
  }
  return {
    contentSha256: sha, recordsSeen: seen, recordsWritten: written, batchIds, stagedOnly: !allowed,
    message: allowed
      ? `${built.entities.length} chủ thể, ${built.products.length} sản phẩm; ${written} bản ghi xuất bản/cập nhật${held ? `, ${held} chờ duyệt` : ''}${invalid ? `, ${invalid} lỗi` : ''}`
      : `Đã nạp staging (lô ${batchIds.join(', ')}); CHƯA công khai vì nguồn chưa cho phép tái phân phối`,
    details: { ...details, invalid, held_for_review: held },
  };
}

async function provinceName(ctx: SyncContext, name: string): Promise<string> {
  const provinces = (await ctx.db.query('SELECT province_id, province_name FROM econ.admin_areas')).rows;
  const id = matchProvince(name, provinces);
  return id ? provinces.find((p: any) => p.province_id === id).province_name : name;
}

// ── Thanh Hoá: CKAN của Cổng dữ liệu mở tỉnh (Sở NN&MT) ──
const TH_ORIGIN = 'https://opendata.thanhhoa.gov.vn';
const TH_DATASET = 'danh-sach-cac-san-pham-ocop-tinh-thanh-hoa';

export const ocopThanhHoa: SyncAdapter = {
  id: 'ocop-thanhhoa',
  sourceId: 'SRC-OCOP-THANHHOA',
  title: 'Sản phẩm OCOP còn thời hạn — Cổng dữ liệu mở Thanh Hoá',
  intervalHours: 24 * 7,
  async run(ctx) {
    const meta = JSON.parse((await ctx.fetcher.fetch(`${TH_ORIGIN}/api/3/action/package_show?id=${TH_DATASET}`, { rawName: 'package_show.json' })).text);
    const resources: any[] = (meta?.result?.resources ?? []).filter((r: any) => /xlsx?/i.test(r.format ?? '') || /\.xlsx?$/i.test(r.url ?? ''));
    // Ưu tiên file "còn thời hạn" mới nhất; không có thì file mới nhất.
    const ts = (r: any) => Date.parse(r.last_modified ?? r.created ?? '') || 0;
    const pick = [...resources].sort((a, b) => Number(/con thoi han|còn thời hạn/i.test(b.name ?? '')) - Number(/con thoi han|còn thời hạn/i.test(a.name ?? '')) || ts(b) - ts(a))[0];
    if (!pick) throw new Error('Bộ dữ liệu không còn file XLSX nào');
    const file = await ctx.fetcher.fetch(pick.url, { binary: true, rawName: 'ocop-thanhhoa.xlsx' });
    const { rows } = readXlsxFirstSheet(file.bytes!);
    const parsed = parseThanhHoaOcop(rows);
    const built = buildOcopRows(parsed.records, {
      prefix: 'TH', sourceId: 'SRC-OCOP-THANHHOA', sourceUrl: `${TH_ORIGIN}/dataset/${TH_DATASET}`,
      sourceTitle: pick.name ?? 'Danh sách sản phẩm OCOP tỉnh Thanh Hoá', province: await provinceName(ctx, 'Thanh Hóa'),
      collectedAt: new Date().toISOString(), asOf: parsed.asOf,
    });
    return load(ctx, 'SRC-OCOP-THANHHOA', 'TH', built, stableHash(parsed.records), parsed.records.length,
      { file: pick.name, as_of: parsed.asOf, skipped: parsed.skipped.length });
  },
};

// ── Sơn La: bảng công khai trên Cổng dữ liệu mở tỉnh (API của cổng yêu cầu xác thực → không dùng) ──
const SL_ORIGIN = 'https://data.sonla.gov.vn';
const SL_PAGE = `${SL_ORIGIN}/detail_data/du-lieu-tong-hop-ve-san-pham-ocop`;
const SL_MAX_PAGES = 100;

export const ocopSonLa: SyncAdapter = {
  id: 'ocop-sonla',
  sourceId: 'SRC-OCOP-SONLA',
  title: 'Dữ liệu tổng hợp sản phẩm OCOP — Cổng dữ liệu mở Sơn La',
  intervalHours: 24 * 7,
  async run(ctx) {
    const first = parseSonLaOcopPage((await ctx.fetcher.fetch(SL_PAGE, { rawName: 'page-1.html' })).text, 1);
    const records = [...first.records];
    const last = Math.min(first.lastPage, SL_MAX_PAGES);
    for (let p = 2; p <= last; p++) {
      records.push(...parseSonLaOcopPage((await ctx.fetcher.fetch(`${SL_PAGE}?page=${p}`, { rawName: `page-${p}.html` })).text, p).records);
    }
    const built = buildOcopRows(records, {
      prefix: 'SL', sourceId: 'SRC-OCOP-SONLA', sourceUrl: SL_PAGE, sourceTitle: 'Dữ liệu tổng hợp về Sản phẩm OCOP (Sơn La)',
      province: await provinceName(ctx, 'Sơn La'), collectedAt: new Date().toISOString(), asOf: first.updatedAt,
    });
    return load(ctx, 'SRC-OCOP-SONLA', 'SL', built, stableHash(records), records.length,
      { pages: last, updated_at: first.updatedAt, truncated: first.lastPage > SL_MAX_PAGES });
  },
};

// ── Quyết định công nhận OCOP của UBND tỉnh (phụ lục PDF trên cổng thông tin điện tử tỉnh) ──
// Mỗi văn bản được người vận hành đọc và đăng ký ở đây (số, ngày, thời hạn, tổng số sản phẩm theo Điều 1).
// Thêm quyết định mới = thêm một mục vào `documents`. Parser tự đối chiếu số sản phẩm từng mục; lệch thì không xuất bản.

export interface DecisionDoc extends DecisionMeta {
  title: string;
  /** Trang công bố văn bản (nguồn trích dẫn). Tệp do cơ quan gửi mà không đăng web: dùng URL trang cơ quan đó. */
  page_url: string;
  /** Tệp PDF đăng công khai. */
  file_url?: string;
  /**
   * Tệp do cơ quan gửi trực tiếp (theo hướng xin file): đường dẫn tương đối trong data/decisions/ (thư mục bị gitignore).
   * Bắt buộc kèm sha256 của tệp và received_from để ghi nguồn.
   */
  local_file?: string;
  sha256?: string;
  /** Ví dụ: "Sở NN&MT Quảng Ngãi gửi qua email ngày 10/12/2026 (công văn số …)". */
  received_from?: string;
}

export interface DecisionAdapterConfig { id: string; sourceId: string; prefix: string; province: string; title: string; documents: DecisionDoc[] }

export const OCOP_DECISION_SETS: DecisionAdapterConfig[] = [
  {
    id: 'ocop-qd-phutho',
    sourceId: 'SRC-OCOP-QD-PHUTHO',
    prefix: 'PT',
    province: 'Phú Thọ',
    title: 'Quyết định công nhận sản phẩm OCOP — UBND tỉnh Phú Thọ',
    documents: [
      {
        decision_no: '2774/QĐ-UBND', decision_date: '2026-08-20', valid_until: '2029-08-20', expected_products: 15,
        issuer: 'UBND tỉnh Phú Thọ',
        title: 'QĐ 2774/QĐ-UBND ngày 20/8/2026 công nhận kết quả đánh giá và cấp Giấy chứng nhận sản phẩm OCOP tỉnh Phú Thọ năm 2026 (đợt 1)',
        page_url: 'https://phutho.gov.vn/15-san-pham-duoc-cap-giay-chung-nhan-ocop-cap-tinh-dot-1-nam-2026-114973',
        file_url: 'https://phutho.gov.vn/Lists/ContentNews/Attachments/114973/2082026Q%C4%902774cong%20nhan%20san%20pham%20ocop%20dot%201%20-%202026.pdf',
      },
    ],
  },
];

/** Thư mục chứa tệp quyết định do cơ quan gửi (mặc định <repo>/data/decisions). */
export function decisionsDir(): string {
  return process.env.DECISIONS_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../../data/decisions');
}

/** Kiểm tra mục registry trước khi chạy: đúng một nguồn tệp; tệp nội bộ phải có sha256 và nơi gửi. */
export function decisionDocProblems(d: DecisionDoc): string[] {
  const p: string[] = [];
  if (!d.file_url === !d.local_file) p.push('cần đúng một trong file_url hoặc local_file');
  if (d.local_file) {
    if (!d.sha256 || !/^[0-9a-f]{64}$/.test(d.sha256)) p.push('local_file cần sha256 (64 ký tự hex)');
    if (!d.received_from?.trim()) p.push('local_file cần received_from (cơ quan gửi, ngày, số công văn)');
    if (path.isAbsolute(d.local_file) || d.local_file.split(/[\\/]/).includes('..')) p.push('local_file phải là đường dẫn tương đối trong data/decisions');
  }
  return p;
}

async function decisionBytes(ctx: SyncContext, d: DecisionDoc): Promise<Uint8Array> {
  const problems = decisionDocProblems(d);
  if (problems.length) throw new Error(`${d.decision_no}: ${problems.join('; ')}`);
  if (d.file_url) {
    const file = await ctx.fetcher.fetch(d.file_url, { binary: true, rawName: `${d.decision_no.replace(/\W+/g, '_')}.pdf` });
    return file.bytes!;
  }
  const full = path.join(decisionsDir(), d.local_file!);
  const bytes = await readFile(full).catch(() => { throw new Error(`${d.decision_no}: không thấy tệp ${full} — đặt tệp cơ quan gửi vào data/decisions/`); });
  const got = createHash('sha256').update(bytes).digest('hex');
  if (got !== d.sha256) throw new Error(`${d.decision_no}: sha256 của ${d.local_file} là ${got}, khác registry — tệp đã đổi, đối chiếu lại với văn bản gốc`);
  return bytes;
}

export function decisionAdapter(cfg: DecisionAdapterConfig): SyncAdapter {
  return {
    id: cfg.id, sourceId: cfg.sourceId, title: cfg.title, intervalHours: 24 * 30,
    async run(ctx) {
      const province = await provinceName(ctx, cfg.province);
      const all: Built = { entities: [], products: [], duplicateRows: 0, codeConflicts: 0 };
      const records: LocalOcopRecord[] = [];
      const docs: Record<string, unknown>[] = [];
      for (const d of cfg.documents) {
        const bytes = await decisionBytes(ctx, d);
        const parsed = parseOcopDecisionTables(await extractPdfTables(bytes), d);
        if (parsed.problems.length) throw new Error(`${d.decision_no}: ${parsed.problems.join('; ')}`);
        records.push(...parsed.records);
        const b = buildOcopRows(parsed.records, {
          prefix: cfg.prefix, sourceId: cfg.sourceId, sourceUrl: d.page_url, sourceTitle: d.title, province,
          collectedAt: new Date().toISOString(), asOf: null,
        });
        // Cùng chủ thể có thể xuất hiện ở nhiều quyết định: giữ bản ghi chủ thể đầu tiên.
        const seen = new Set(all.entities.map((e) => e.id));
        all.entities.push(...b.entities.filter((e) => !seen.has(e.id!)));
        all.products.push(...b.products);
        all.duplicateRows += b.duplicateRows;
        docs.push({
          decision_no: d.decision_no, products: parsed.records.length, sections: parsed.sections,
          ...(d.local_file ? { local_file: d.local_file, sha256: d.sha256, received_from: d.received_from } : { file_url: d.file_url }),
        });
      }
      return load(ctx, cfg.sourceId, cfg.prefix, all, stableHash(records), records.length, { documents: docs });
    },
  };
}

export const ocopDecisionAdapters: SyncAdapter[] = OCOP_DECISION_SETS.map(decisionAdapter);
