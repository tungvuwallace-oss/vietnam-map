// mtqg.gov.vn — nhóm chỉ tiêu OCOP (OCOP-01…10) theo tỉnh → econ.aggregate_stats.
// Đây là SỐ LIỆU TỔNG HỢP: không bao giờ thành điểm trên bản đồ (rule 6).

import { matchProvince } from '@vnmap/core';
import { withTx } from '../../db.ts';
import { addReview } from '../../econ/importer.ts';
import { parseMtqgIndicator, listMtqgIndicatorCodes, stableHash, type MtqgIndicator } from '../parsers.ts';
import type { SyncAdapter } from '../types.ts';

const BASE = 'https://mtqg.gov.vn/chi-tieu/';

export const mtqgOcop: SyncAdapter = {
  id: 'mtqg-ocop',
  sourceId: 'SRC-OCOP-002',
  title: 'Chỉ tiêu OCOP theo tỉnh (mtqg.gov.vn)',
  intervalHours: 24,
  async run(ctx) {
    const first = await ctx.fetcher.fetch(`${BASE}OCOP-06`, { rawName: 'OCOP-06.html' });
    const codes = listMtqgIndicatorCodes(first.text, 'OCOP-');
    if (!codes.includes('OCOP-06')) codes.push('OCOP-06');
    const indicators: MtqgIndicator[] = [];
    const skipped: string[] = [];
    for (const code of codes.sort()) {
      const html = code === 'OCOP-06' ? first.text : (await ctx.fetcher.fetch(`${BASE}${code}`, { rawName: `${code}.html` })).text;
      const ind = parseMtqgIndicator(html);
      if (!ind || ind.code !== code) { skipped.push(`${code}: không đọc được cấu trúc trang`); continue; }
      if (!ind.national && ind.provinces.length === 0) { skipped.push(`${code}: chưa có số liệu`); continue; }
      indicators.push(ind);
    }
    const sha = stableHash(indicators);
    const seen = indicators.reduce((n, i) => n + i.provinces.length + (i.national ? 1 : 0), 0);
    if (sha === ctx.state.content_sha256) return { contentSha256: sha, unchanged: true, recordsSeen: seen, recordsWritten: 0 };
    if (ctx.dryRun) return { contentSha256: sha, recordsSeen: seen, recordsWritten: 0, details: { indicators: indicators.map((i) => i.code), skipped } };

    const provinces = (await ctx.db.query('SELECT province_id, province_name FROM econ.admin_areas')).rows;
    const collectedAt = new Date().toISOString();
    const unmatched: string[] = [];
    let written = 0;
    await withTx(ctx.db, ctx.actor, 'sync mtqg-ocop', async (c) => {
      for (const ind of indicators) {
        const asOf = ind.asOf ?? collectedAt.slice(0, 10);
        const note = ind.asOf ? null : 'Trang không ghi ngày cập nhật; as_of = ngày thu thập.';
        const url = `${BASE}${ind.code}`;
        const upsert = (scope: 'national' | 'province', provinceId: string | null, v: { value: number; unit: string }, srcCode: string | null, label: string | null) =>
          c.query(
            `INSERT INTO econ.aggregate_stats (indicator_code, indicator_name, scope, province_id, value, unit, as_of, period,
               source_id, source_url, collected_at, notes, source_province_code, source_label)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'SRC-OCOP-002',$9,$10,$11,$12,$13)
             ON CONFLICT ON CONSTRAINT aggregate_stats_uniq DO UPDATE SET
               indicator_name = EXCLUDED.indicator_name, value = EXCLUDED.value, unit = EXCLUDED.unit, period = EXCLUDED.period,
               source_url = EXCLUDED.source_url, collected_at = EXCLUDED.collected_at, notes = EXCLUDED.notes,
               source_province_code = EXCLUDED.source_province_code, source_label = EXCLUDED.source_label, updated_at = now()
             WHERE econ.aggregate_stats.value IS DISTINCT FROM EXCLUDED.value OR econ.aggregate_stats.unit IS DISTINCT FROM EXCLUDED.unit`,
            [ind.code, ind.name, scope, provinceId, v.value, v.unit || null, asOf, ind.period, url, collectedAt, note, srcCode, label]);
        if (ind.national) written += (await upsert('national', null, ind.national, null, 'Cả nước')).rowCount ?? 0;
        for (const p of ind.provinces) {
          const pid = matchProvince(p.label || p.name, provinces) ?? matchProvince(p.name, provinces);
          if (!pid) {
            unmatched.push(`${ind.code}: "${p.label}"`);
            await addReview(c, {
              item_type: 'validation_warning', table_name: 'aggregate_stats', record_id: `${ind.code}:${p.sourceCode}`,
              reason: `Tên tỉnh "${p.label}" (mã nguồn ${p.sourceCode}) không khớp danh mục 34 tỉnh — số liệu chưa được ghi.`,
              details: { indicator: ind.code, value: p.value, unit: p.unit, source_url: url }, priority: 2,
            });
            continue;
          }
          written += (await upsert('province', pid, p, p.sourceCode, p.label)).rowCount ?? 0;
          await c.query(
            `INSERT INTO econ.external_ids (entity_table, entity_id, scheme, external_id, source_id) VALUES ('admin_areas', $1, 'mtqg_province', $2, 'SRC-OCOP-002')
             ON CONFLICT DO NOTHING`, [pid, p.sourceCode]);
        }
      }
      await c.query(`UPDATE econ.sources SET last_accessed_at = now() WHERE source_id = 'SRC-OCOP-002'`);
    });
    return {
      contentSha256: sha, recordsSeen: seen, recordsWritten: written,
      message: `${indicators.length} chỉ tiêu, ${written} giá trị mới/thay đổi${unmatched.length ? `, ${unmatched.length} tên tỉnh không khớp` : ''}`,
      details: { indicators: indicators.map((i) => ({ code: i.code, name: i.name, as_of: i.asOf, provinces: i.provinces.length })), skipped, unmatched },
    };
  },
};
