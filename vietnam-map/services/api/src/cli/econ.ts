// CLI dữ liệu kinh tế.  Chạy:  npm run econ -- <lệnh> [tham số]
//
//   migrate                         chạy pipeline/sql/*.sql (idempotent)
//   seed-reference <thư mục>        nạp danh mục nguồn + 34 tỉnh (nguon_du_lieu.csv, dm_34_tinh_thanh.csv)
//   validate <file.csv>…            chỉ kiểm tra, không ghi DB (in lỗi/cảnh báo)
//   import <file.csv>… [--kind=…] [--publish] [--raw-dir=data/raw]
//                                   nạp vào staging (và xuất bản nếu --publish); file gốc được chép bất biến vào raw-dir
//   import-dir <thư mục> [--publish] nạp mọi file template có trong thư mục theo đúng thứ tự phụ thuộc
//   publish <batchId>               xuất bản một lô đã staging
//   expire                          đưa chứng nhận OCOP hết hạn vào hàng đợi duyệt
//   export <thư mục>                xuất GeoJSON + CSV cho frontend
//   report [file.md]                báo cáo độ phủ: tỉnh thiếu dữ liệu, bản ghi thiếu toạ độ, hàng đợi duyệt
//   sync <adapter…|all> [--due] [--dry-run] [--force]
//                                   đồng bộ nguồn quốc gia (mtqg-ocop, investvietnam-zones, wikidata-labels,
//                                   osm-industrial, maintenance). --due: chỉ chạy adapter đã đến hạn;
//                                   --force: ghi lại kể cả khi nội dung nguồn không đổi
//   sync-status                     trạng thái từng adapter, lần chạy gần nhất, giấy phép nguồn

import { readFile, writeFile, mkdir, readdir, copyFile, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv, validateEconRecord, ECON_KINDS, type EconKind } from '@vnmap/core';
import { config } from '../config.ts';
import { createPool, type Db } from '../db.ts';
import { stageCsv, publishBatch, detectKind, queueExpiredCertificates } from '../econ/importer.ts';
import { mapProvinceRow, mapSourceCatalogRow, findAdapter } from '../econ/adapters.ts';
import { upsertProvinces } from '../econ/review.ts';
import { exportCsv, exportGeoJSON, EXPORT_LAYERS } from '../econ/export.ts';
import { coverage } from '../econ/queries.ts';
import { runSync, syncStatus } from '../sync/runner.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const ACTOR = `cli:${process.env.USER ?? 'unknown'}`;

/** Thứ tự nạp: nguồn trước, rồi chủ thể, sản phẩm/địa điểm, khu, ranh giới. */
const ORDER: EconKind[] = ['sources_registry', 'ocop_entities', 'ocop_products', 'ocop_locations', 'industrial_parks', 'industrial_clusters', 'industrial_boundaries'];

function flags(args: string[]) {
  const f: Record<string, string | boolean> = {};
  const rest: string[] = [];
  for (const a of args) {
    const m = a.match(/^--([\w-]+)(?:=(.*))?$/);
    if (m) f[m[1]!] = m[2] ?? true; else rest.push(a);
  }
  return { f, rest };
}

async function migrate(db: Db) {
  const dir = path.join(ROOT, 'pipeline/sql');
  for (const file of (await readdir(dir)).filter((x) => x.endsWith('.sql')).sort()) {
    await db.query(await readFile(path.join(dir, file), 'utf8'));
    console.log(`✓ ${file}`);
  }
}

async function seedReference(db: Db, dir: string) {
  const src = parseCsv(await readFile(path.join(dir, 'nguon_du_lieu.csv'), 'utf8')).rows.map(mapSourceCatalogRow);
  let n = 0;
  for (const s of src) {
    const v = validateEconRecord('sources_registry', s);
    if (!v.ok) { console.warn(`  ! nguồn ${s.source_id}: ${v.errors.map((e) => `${e.field} ${e.message}`).join('; ')}`); continue; }
    await db.query(
      `INSERT INTO econ.sources (source_id, source_owner, source_name, source_url, source_type, coverage, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (source_id) DO UPDATE SET source_owner = EXCLUDED.source_owner, source_name = EXCLUDED.source_name,
         source_url = EXCLUDED.source_url, source_type = EXCLUDED.source_type, coverage = EXCLUDED.coverage, notes = EXCLUDED.notes, updated_at = now()`,
      [s.source_id, s.source_owner, s.source_name, s.source_url, s.source_type || null, s.coverage || null, s.notes || null]);
    n++;
  }
  console.log(`✓ ${n} nguồn dữ liệu`);
  const prov = parseCsv(await readFile(path.join(dir, 'dm_34_tinh_thanh.csv'), 'utf8')).rows.map(mapProvinceRow);
  console.log(`✓ ${await upsertProvinces(db, prov, ACTOR)} tỉnh/thành`);
}

/** Lưu bản sao bất biến của file nguồn: data/raw/<kind>/<ngày>/<sha8>-<tên file>. Không ghi đè. */
async function keepRaw(file: string, text: string, kind: string, rawDir: string): Promise<string> {
  const sha = createHash('sha256').update(text).digest('hex').slice(0, 8);
  const day = new Date().toISOString().slice(0, 10);
  const dest = path.join(rawDir, kind, day, `${sha}-${path.basename(file)}`);
  await mkdir(path.dirname(dest), { recursive: true });
  try { await access(dest); } catch { await copyFile(file, dest); }
  return path.relative(ROOT, dest);
}

async function importFiles(db: Db, files: string[], f: Record<string, string | boolean>) {
  const rawDir = path.resolve(typeof f['raw-dir'] === 'string' ? f['raw-dir'] : path.join(ROOT, 'data/raw'));
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    const { headers, rows } = parseCsv(text);
    if (rows.length === 0) { console.log(`– ${path.basename(file)}: template rỗng, bỏ qua`); continue; }
    const kind = (typeof f.kind === 'string' ? f.kind : detectKind(file, headers)?.kind) as EconKind | undefined;
    if (!kind) { console.log(`– ${path.basename(file)}: không nhận ra định dạng, bỏ qua`); continue; }
    const rawPath = await keepRaw(file, text, kind, rawDir);
    const r = await stageCsv(db, { text, fileName: path.basename(file), kind, actor: ACTOR, rawPath });
    console.log(`→ ${path.basename(file)} [${kind}${r.adapter ? `, adapter ${r.adapter}` : ''}] lô #${r.batchId}: ${r.total} dòng, ${r.valid} hợp lệ, ${r.invalid} lỗi, ${r.withWarnings} cảnh báo`);
    for (const e of r.sampleErrors) console.log(`   dòng ${e.row}${e.id ? ` (${e.id})` : ''}: ${e.errors.map((x) => `${x.field} ${x.message}`).join('; ')}`);
    if (f.publish && r.valid > 0) {
      const p = await publishBatch(db, r.batchId, ACTOR);
      console.log(`   ✓ xuất bản: +${p.inserted} mới, ${p.updated} cập nhật, ${p.heldForReview} giữ lại chờ duyệt, ${p.failed} lỗi DB, ${p.reviewItems} mục duyệt mới`);
    }
  }
}

async function validateOnly(files: string[]) {
  let bad = 0;
  for (const file of files) {
    const { headers, rows } = parseCsv(await readFile(file, 'utf8'));
    const det = detectKind(file, headers);
    if (!det) { console.log(`? ${file}: không nhận ra định dạng`); bad++; continue; }
    const adapter = det.adapter ? findAdapter(file, headers) : undefined;
    let errs = 0, warns = 0;
    rows.forEach((raw, i) => {
      const row = adapter ? adapter.map(raw, { provinces: new Map(), importedAt: new Date().toISOString() }).row : raw;
      const v = validateEconRecord(det.kind, row);
      if (!v.ok) { errs++; console.log(`  ${path.basename(file)}:${i + 2} ${v.errors.map((e) => `${e.field} ${e.message}`).join('; ')}`); }
      if (v.warnings.length) warns++;
    });
    console.log(`${errs ? '✗' : '✓'} ${path.basename(file)} [${det.kind}]: ${rows.length} dòng, ${errs} lỗi, ${warns} cảnh báo`);
    bad += errs;
  }
  if (bad) process.exitCode = 1;
}

async function exportAll(db: Db, dir: string) {
  await mkdir(dir, { recursive: true });
  for (const layer of EXPORT_LAYERS) {
    const fc = await exportGeoJSON(db, layer);
    if (fc) await writeFile(path.join(dir, `${layer}.geojson`), JSON.stringify(fc));
    await writeFile(path.join(dir, `${layer}.csv`), await exportCsv(db, layer));
    console.log(`✓ ${layer}${fc ? ` (${fc.features.length} đối tượng)` : ''}`);
  }
}

async function report(db: Db, out?: string) {
  const c = await coverage(db);
  const t = c.totals;
  const lines = [
    `# Báo cáo độ phủ dữ liệu kinh tế — ${c.generated_at.slice(0, 10)}`,
    '',
    '> Chỉ tính bản ghi đã xuất bản, chưa bị loại/gộp. Số liệu tổng hợp quốc gia (nếu có) nằm riêng ở cuối, không phải bản ghi địa điểm.',
    '',
    '## Tổng',
    '',
    `- Tỉnh/thành trong danh mục: ${t.provinces}; chưa có bản ghi nào: **${t.provinces_without_data}**`,
    `- Chủ thể OCOP: ${t.ocop_entities} (chưa lên lớp điểm: ${t.ocop_entities_without_point})`,
    `- Sản phẩm OCOP còn hạn: ${t.ocop_products_valid}; hết hạn: ${t.ocop_products_expired}`,
    `- KCN: ${t.industrial_parks}; CCN: ${t.industrial_clusters} (thiếu toạ độ: ${t.industrial_without_point})`,
    `- Hàng đợi duyệt đang mở: ${Object.entries(c.open_review).map(([k, v]) => `${k} ${v}`).join(', ') || '0'}`,
    '',
    '## Theo tỉnh',
    '',
    '| Tỉnh/thành | Chủ thể OCOP | đã xác minh | chưa có điểm | SP còn hạn | SP hết hạn | KCN | CCN | Thu thập gần nhất |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---|',
    ...c.provinces.map((p: any) => `| ${p.province_name} | ${p.ocop_entities} | ${p.ocop_entities_verified} | ${p.ocop_entities_without_point} | ${p.ocop_products_valid} | ${p.ocop_products_expired} | ${p.industrial_parks} | ${p.industrial_clusters} | ${p.last_collected_at ? new Date(p.last_collected_at).toISOString().slice(0, 10) : '—'} |`),
    '',
    '## Tỉnh chưa có dữ liệu',
    '',
    c.missing_provinces.length ? c.missing_provinces.map((p) => `- ${p}`).join('\n') : '_Không có._',
    '',
    '## Tên tỉnh không khớp danh mục 34 tỉnh',
    '',
    c.unmatched_provinces.length ? c.unmatched_provinces.map((u: any) => `- ${u.table_name}: "${u.province}" (${u.n})`).join('\n') : '_Không có._',
    '',
    '## Nguồn',
    '',
    '| source_id | Tên | Loại | Bản ghi | Thu thập gần nhất |',
    '|---|---|---|---:|---|',
    ...c.sources.map((s: any) => `| ${s.source_id} | ${s.source_name} | ${s.source_type ?? ''} | ${s.records} | ${s.last_collected_at ? new Date(s.last_collected_at).toISOString().slice(0, 10) : '—'} |`),
    '',
    '## Số liệu tổng hợp (không phải bản ghi)',
    '',
    c.aggregate_stats.length ? c.aggregate_stats.map((s: any) => `- ${s.indicator_name}: ${s.value} ${s.unit ?? ''} (${s.scope}, ${s.as_of}, ${s.source_id})`).join('\n') : '_Chưa nhập._',
    '',
    'Danh sách bản ghi thiếu toạ độ: `npm run econ -- export <thư mục>` → `missing-coordinates.csv`.',
    '',
  ];
  const md = lines.join('\n');
  if (out) { await writeFile(out, md); console.log(`✓ Đã ghi ${out}`); } else console.log(md);
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  const { f, rest: given } = flags(args);
  // npm -w chạy trong services/api; đường dẫn người dùng gõ được tính từ thư mục họ đứng (INIT_CWD).
  const rest = given.map((p) => path.resolve(process.env.INIT_CWD ?? process.cwd(), p));
  if (typeof f['raw-dir'] === 'string') f['raw-dir'] = path.resolve(process.env.INIT_CWD ?? process.cwd(), f['raw-dir']);
  if (!cmd || cmd === 'help') {
    console.log((await readFile(fileURLToPath(import.meta.url), 'utf8')).split('\n').filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n'));
    return;
  }
  if (cmd === 'validate') return validateOnly(rest);
  const db = createPool(config.databaseUrl);
  try {
    switch (cmd) {
      case 'migrate': await migrate(db); break;
      case 'sync': {
        const ids = given.length === 0 || given.includes('all') ? 'all' as const : given;
        const reps = await runSync(db, ids, { due: !!f.due, dryRun: !!f['dry-run'], force: !!f.force, trigger: f.due ? 'schedule' : 'manual', rawDir: path.join(ROOT, 'data/raw/sync') });
        if (reps.some((r) => r.status === 'failed')) process.exitCode = 1;
        break;
      }
      case 'sync-status': {
        for (const s of await syncStatus(db)) {
          console.log(`${s.adapter.padEnd(22)} ${String(s.last_status ?? 'chưa chạy').padEnd(12)} thành công gần nhất: ${s.last_success_at ? new Date(s.last_success_at).toISOString() : '—'}  lỗi liên tiếp: ${s.consecutive_failures ?? 0}`
            + (s.source_id ? `  [${s.source_id}: ${s.license_status}${s.redistribution_allowed ? '' : ', CHƯA được công khai'}]` : ''));
          if (s.last_run?.message) console.log(`${''.padEnd(23)}↳ ${s.last_run.message}`);
        }
        break;
      }
      case 'seed-reference': await seedReference(db, rest[0] ?? path.join(ROOT, '../Vietnam_Map_Local_Data_CSV_PostGIS')); break;
      case 'import': await importFiles(db, rest, f); break;
      case 'import-dir': {
        const dir = rest[0]!;
        const names = (await readdir(dir)).filter((n) => n.endsWith('.csv'));
        const rank = (n: string) => {
          const k = (ECON_KINDS as string[]).includes(n.replace(/\.csv$/, '')) ? n.replace(/\.csv$/, '') : undefined;
          const i = ORDER.indexOf((k ?? findAdapterKind(n)) as EconKind);
          return i < 0 ? 99 : i;
        };
        const files = names.filter((n) => rank(n) < 99).sort((a, b) => rank(a) - rank(b)).map((n) => path.join(dir, n));
        await importFiles(db, files, f);
        break;
      }
      case 'publish': console.log(await publishBatch(db, Number(given[0]), ACTOR)); break;
      case 'expire': console.log(`✓ ${await queueExpiredCertificates(db)} chứng nhận hết hạn mới vào hàng đợi`); break;
      case 'export': await exportAll(db, rest[0] ?? path.join(ROOT, 'data/output/econ')); break;
      case 'report': await report(db, rest[0]); break;
      default: console.error(`Lệnh không hợp lệ: ${cmd}. Chạy "npm run econ -- help".`); process.exitCode = 1;
    }
  } finally {
    await db.end();
  }
}

function findAdapterKind(name: string): string | undefined {
  const map: Record<string, EconKind> = { 'ocop_chu_the.csv': 'ocop_entities', 'ocop_san_pham.csv': 'ocop_products', 'kcn.csv': 'industrial_parks', 'ccn.csv': 'industrial_clusters' };
  return map[name.toLowerCase()];
}

main().catch((e) => { console.error(`✗ ${e.message}`); process.exit(1); });
