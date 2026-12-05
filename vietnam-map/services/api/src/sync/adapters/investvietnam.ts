// investvietnam.gov.vn — danh sách khu công nghiệp trên bản đồ của Cổng thông tin quốc gia về đầu tư.
// Dùng đúng dịch vụ JSON công khai mà trang bản đồ gọi (không đăng nhập, robots.txt không cấm).
//
// Giới hạn đã biết (kiểm tra 05/12/2026):
//  - Bản quyền "© INVESTPROCEN", không có điều khoản sử dụng → redistribution_allowed = false:
//    chỉ nạp vào staging, KHÔNG tự xuất bản. Khi có văn bản cho phép, đổi econ.sources rồi chạy lại.
//  - Nguồn không ghi tình trạng pháp lý/hoạt động → legal_status/operating_status = unknown.
//  - Đường dẫn dùng tên tỉnh trước sắp xếp 2025 (vd bac-giang, binh-duong) → không tự quy đổi sang tỉnh mới.
//  - Có toạ độ đặt sai tỉnh (vd "KCN Đại Kim" gắn bac-ninh nhưng toạ độ ở đồng bằng sông Hồng phía nam)
//    → toạ độ chỉ được coi là "nguồn công bố, chưa đối chiếu".
//  - Bản zh không có dữ liệu; ja/ko chủ yếu là trang cơ hội đầu tư, không phải danh mục KCN.

import { toCsv, matchProvince, ECON_SCHEMAS } from '@vnmap/core';
import { stageCsv, publishBatch } from '../../econ/importer.ts';
import { withTx } from '../../db.ts';
import { parseInvestVietnamZones, pairZoneTranslations, classifyIndustrialTitle, cleanZoneTitle, stableHash, type InvestVietnamZone } from '../parsers.ts';
import { sourceAllowsRedistribution } from '../sources.ts';
import type { SyncAdapter } from '../types.ts';

const ORIGIN = 'https://investvietnam.gov.vn';
const ENDPOINT = `${ORIGIN}/WebService/MapService.asmx/GetKcnJson2`;
const SOURCE_ID = 'SRC-INVESTVN';

async function zones(ctx: Parameters<SyncAdapter['run']>[0], lang: string): Promise<InvestVietnamZone[]> {
  const r = await ctx.fetcher.fetch(ENDPOINT, {
    method: 'POST',
    body: JSON.stringify({ lang, listProductId: '' }),
    headers: { 'content-type': 'application/json; charset=utf-8', accept: 'application/json' },
    rawName: `GetKcnJson2-${lang}.json`,
  });
  return parseInvestVietnamZones(r.text);
}

export const investVietnamZones: SyncAdapter = {
  id: 'investvietnam-zones',
  sourceId: SOURCE_ID,
  title: 'Danh sách KCN trên bản đồ investvietnam.gov.vn (vi + en)',
  intervalHours: 24 * 7,
  async run(ctx) {
    const vi = await zones(ctx, 'vi');
    const en = await zones(ctx, 'en');
    const sha = stableHash({ vi, en });
    if (sha === ctx.state.content_sha256) return { contentSha256: sha, unchanged: true, recordsSeen: vi.length, recordsWritten: 0 };

    const provinces = (await ctx.db.query('SELECT province_id, province_name FROM econ.admin_areas')).rows;
    const nameOf = new Map(provinces.map((p: any) => [p.province_id, p.province_name]));
    const collectedAt = new Date().toISOString();
    const rows: Record<'industrial_parks' | 'industrial_clusters', Record<string, string>[]> = { industrial_parks: [], industrial_clusters: [] };
    let withPoint = 0, noProvince = 0;
    for (const z of vi) {
      const cls = classifyIndustrialTitle(z.title);
      const pid = z.provinceSlug ? matchProvince(z.provinceSlug.replace(/-/g, ' '), provinces) : null;
      if (!pid) noProvince++;
      if (z.lat !== null) withPoint++;
      const notes = [
        'Toạ độ do investvietnam.gov.vn công bố, chưa đối chiếu với quyết định thành lập/ranh giới.',
        'Nguồn không ghi tình trạng pháp lý và hoạt động.',
        z.provinceSlug && !pid ? `Đường dẫn nguồn ghi địa danh "${z.provinceSlug}" (có thể là tỉnh trước sắp xếp 2025) — chưa quy đổi.` : '',
      ].filter(Boolean).join(' ');
      const row: Record<string, string> = {
        id: `IVN-${z.id}`,
        name: cleanZoneTitle(z.title),
        province_name_current: pid ? String(nameOf.get(pid)) : '',
        address_source: z.provinceSlug ? z.provinceSlug.replace(/-/g, ' ') : '',
        latitude: z.lat !== null ? String(z.lat) : '',
        longitude: z.lng !== null ? String(z.lng) : '',
        legal_status: 'unknown',
        operating_status: 'unknown',
        verification_status: 'unverified',
        source_id: SOURCE_ID,
        source_url: `${ORIGIN}${encodeURI(decodeURI(z.link))}`,
        source_title: z.title,
        collected_at: collectedAt,
        verification_notes: notes,
      };
      if (cls.kind === 'industrial_parks') rows.industrial_parks.push({ ...row, park_type: cls.park_type });
      else rows.industrial_clusters.push({ ...row, cluster_type: cls.cluster_type });
    }

    const pairs = pairZoneTranslations(vi, en);
    const details = { vi: vi.length, en: en.length, with_point: withPoint, without_current_province: noProvince, en_paired: pairs.size };
    if (ctx.dryRun) return { contentSha256: sha, recordsSeen: vi.length, recordsWritten: 0, details };

    const allowed = await sourceAllowsRedistribution(ctx.db, SOURCE_ID);
    const batchIds: number[] = [];
    let written = 0;
    for (const kind of ['industrial_parks', 'industrial_clusters'] as const) {
      if (!rows[kind].length) continue;
      const headers = Object.keys(ECON_SCHEMAS[kind]).filter((h) => rows[kind].some((r) => h in r));
      const staged = await stageCsv(ctx.db, { text: toCsv(headers, rows[kind]), fileName: `investvietnam-${kind}.csv`, kind, actor: ctx.actor, today: ctx.today });
      batchIds.push(staged.batchId);
      if (allowed && staged.valid > 0) {
        const p = await publishBatch(ctx.db, staged.batchId, ctx.actor, { today: ctx.today });
        written += p.inserted + p.updated;
      }
    }

    // Tên tiếng Anh do chính nguồn công bố — chỉ hiển thị công khai khi nguồn cho phép (lọc ở API).
    await withTx(ctx.db, ctx.actor, 'sync investvietnam i18n', async (c) => {
      for (const [viId, e] of pairs) {
        await c.query(
          `INSERT INTO econ.i18n_names (entity_table, entity_id, lang, name, source_id, source_url, collected_at)
           VALUES ('industrial_assets', $1, 'en', $2, $3, $4, $5)
           ON CONFLICT (entity_table, entity_id, lang, source_id) DO UPDATE SET name = EXCLUDED.name, source_url = EXCLUDED.source_url, collected_at = EXCLUDED.collected_at`,
          [`IVN-${viId}`, e.title, SOURCE_ID, `${ORIGIN}${encodeURI(decodeURI(e.link))}`, collectedAt]);
        await c.query(
          `INSERT INTO econ.external_ids (entity_table, entity_id, scheme, external_id, source_id) VALUES ('industrial_assets', $1, 'investvietnam', $2, $3)
           ON CONFLICT DO NOTHING`, [`IVN-${viId}`, viId, SOURCE_ID]);
      }
    });

    return {
      contentSha256: sha, recordsSeen: vi.length, recordsWritten: written, batchIds, stagedOnly: !allowed,
      message: allowed
        ? `${vi.length} khu, ${written} bản ghi xuất bản/cập nhật`
        : `${vi.length} khu đã nạp staging (lô ${batchIds.join(', ')}); CHƯA công khai vì nguồn chưa cho phép tái phân phối`,
      details,
    };
  },
};
