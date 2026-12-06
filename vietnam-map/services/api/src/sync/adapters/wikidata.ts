// Wikidata (CC0) — nhãn vi/en/zh/ja/ko cho 34 tỉnh/thành và cho KCN đã gắn mã Wikidata.
//
// Đọc trang HTML của từng mục (https://www.wikidata.org/wiki/Q…?uselang=…), là đường robots.txt của Wikidata
// cho phép. Không gọi /sparql, /w/api.php hay Special:EntityData vì robots.txt cấm các đường này.
//   1. Trang Việt Nam (Q881), thuộc tính P150 "chứa đơn vị hành chính": danh sách mã Q của tỉnh/thành hiện hành.
//      Bỏ giá trị hạng "deprecated" và giá trị có P582 (ngày kết thúc).
//   2. Mỗi mã Q: một trang cho mỗi ngôn ngữ (vi, zh-cn, ja, ko). Chỉ lấy nhãn đúng ngôn ngữ đó, không lấy nhãn dự
//      phòng. Tiếng Trung ưu tiên zh-cn → zh-hans → zh. Tiếng Anh có sẵn trên mọi trang.
// Tỉnh khớp khi nhãn vi khớp đúng một tỉnh trong CSDL. Không tạo bản ghi mới, không lấy toạ độ.
// KCN: chỉ làm mới nhãn cho khu đã có mã Wikidata trong econ.external_ids (do người duyệt gắn).
// Mỗi trang cách nhau ≥ 3 giây (PoliteFetcher): 34 tỉnh × 4 ngôn ngữ ≈ 7 phút.

import { matchProvince } from '@vnmap/core';
import { withTx } from '../../db.ts';
import { parseWikidataItemStatements, parseWikidataLabel, stableHash } from '../parsers.ts';
import type { SyncAdapter, SyncContext } from '../types.ts';

const SOURCE_ID = 'SRC-WIKIDATA';
const VIETNAM = 'Q881';
type L = 'vi' | 'en' | 'zh' | 'ja' | 'ko';
const LANGS: L[] = ['vi', 'en', 'zh', 'ja', 'ko'];

const itemUrl = (qid: string, uselang?: string) => `https://www.wikidata.org/wiki/${qid}${uselang ? `?uselang=${uselang}` : ''}`;

async function page(ctx: SyncContext, qid: string, uselang: string): Promise<string> {
  const r = await ctx.fetcher.fetch(itemUrl(qid, uselang), { rawName: `${qid}-${uselang}.html`, timeoutMs: 60_000 });
  return r.text;
}

/** Nhãn 5 ngôn ngữ của một mục; mỗi ngôn ngữ chỉ khi mục có nhãn đúng ngôn ngữ đó. */
export async function itemLabels(ctx: SyncContext, qid: string): Promise<Partial<Record<L, string>>> {
  const out: Partial<Record<L, string>> = {};
  const vi = await page(ctx, qid, 'vi');
  const set = (l: L, v: string | null) => { if (v) out[l] = v; };
  set('vi', parseWikidataLabel(vi, 'vi'));
  set('en', parseWikidataLabel(vi, 'en'));
  for (const zh of ['zh-cn', 'zh-hans', 'zh']) {
    const v = parseWikidataLabel(await page(ctx, qid, zh), zh);
    if (v) { out.zh = v; break; }
  }
  set('ja', parseWikidataLabel(await page(ctx, qid, 'ja'), 'ja'));
  set('ko', parseWikidataLabel(await page(ctx, qid, 'ko'), 'ko'));
  return out;
}

/** Mã Q của tỉnh/thành hiện hành theo P150 của Việt Nam. */
export function currentSubdivisions(html: string): string[] {
  return parseWikidataItemStatements(html, 'P150')
    .filter((s) => s.rank !== 'deprecated' && !s.qualifiers.includes('P582'))
    .map((s) => s.qid);
}

export const wikidataLabels: SyncAdapter = {
  id: 'wikidata-labels',
  sourceId: SOURCE_ID,
  title: 'Nhãn đa ngữ tỉnh/thành và KCN (Wikidata, CC0)',
  intervalHours: 24 * 7,
  async run(ctx) {
    const qids = currentSubdivisions(await page(ctx, VIETNAM, 'en'));
    if (qids.length < 30 || qids.length > 40) throw new Error(`P150 của Q881 có ${qids.length} giá trị — khác hẳn 34 tỉnh/thành, dừng để kiểm tra`);

    const areas = (await ctx.db.query('SELECT province_id, province_name FROM econ.admin_areas')).rows;
    const parks = (await ctx.db.query(
      `SELECT x.entity_id AS id, x.external_id AS qid FROM econ.external_ids x
         JOIN econ.industrial_assets a ON a.id = x.entity_id AND a.merged_into IS NULL AND a.verification_status <> 'rejected'
        WHERE x.entity_table = 'industrial_assets' AND x.scheme = 'wikidata'`)).rows as Array<{ id: string; qid: string }>;

    const provinces: Array<{ qid: string; labels: Partial<Record<L, string>> }> = [];
    for (const qid of qids) provinces.push({ qid, labels: await itemLabels(ctx, qid) });
    const parkItems: Array<{ id: string; qid: string; labels: Partial<Record<L, string>> }> = [];
    for (const p of parks) parkItems.push({ ...p, labels: await itemLabels(ctx, p.qid) });

    const sha = stableHash({ provinces, parkItems });
    const seen = provinces.length + parkItems.length;
    if (sha === ctx.state.content_sha256) return { contentSha256: sha, unchanged: true, recordsSeen: seen, recordsWritten: 0 };

    const matches: Array<{ table: 'admin_areas' | 'industrial_assets'; id: string; qid: string; labels: Partial<Record<L, string>> }> = [];
    const claimed = new Map<string, number>();
    const unmatched: string[] = [];
    for (const p of provinces) {
      const id = p.labels.vi ? matchProvince(p.labels.vi, areas) : null;
      if (!id) { unmatched.push(`${p.qid} ${p.labels.vi ?? '(không có nhãn vi)'}`); continue; }
      matches.push({ table: 'admin_areas', id, ...p });
      claimed.set(id, (claimed.get(id) ?? 0) + 1);
    }
    for (const k of parkItems) matches.push({ table: 'industrial_assets', ...k });
    // Hai mục Wikidata cùng khớp một tỉnh → bỏ cả hai, không đoán.
    const finalMatches = matches.filter((m) => m.table !== 'admin_areas' || claimed.get(m.id) === 1);
    const ambiguous = [...claimed].filter(([, n]) => n > 1).map(([id]) => id);
    const missing = Object.fromEntries(LANGS.map((l) => [l, finalMatches.filter((m) => !m.labels[l]).map((m) => m.qid)]));
    const details = {
      method: 'item HTML pages (robots.txt allows /wiki/Q…)', subdivisions_on_wikidata: qids.length,
      provinces_matched: finalMatches.filter((m) => m.table === 'admin_areas').length, unmatched, ambiguous_provinces: ambiguous,
      parks_with_qid: parkItems.length, missing_labels: missing,
    };
    if (ctx.dryRun) return { contentSha256: sha, recordsSeen: seen, recordsWritten: 0, details };

    const collectedAt = new Date().toISOString();
    let written = 0;
    await withTx(ctx.db, ctx.actor, 'sync wikidata-labels', async (c) => {
      for (const m of finalMatches) {
        for (const lang of LANGS) {
          const name = m.labels[lang];
          if (!name) continue;
          const r = await c.query(
            `INSERT INTO econ.i18n_names (entity_table, entity_id, lang, name, source_id, source_url, collected_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7)
             ON CONFLICT (entity_table, entity_id, lang, source_id) DO UPDATE SET name = EXCLUDED.name, source_url = EXCLUDED.source_url, collected_at = EXCLUDED.collected_at
             WHERE econ.i18n_names.name IS DISTINCT FROM EXCLUDED.name`,
            [m.table, m.id, lang, name, SOURCE_ID, itemUrl(m.qid), collectedAt]);
          written += r.rowCount ?? 0;
        }
        await c.query(
          `INSERT INTO econ.external_ids (entity_table, entity_id, scheme, external_id, source_id) VALUES ($1,$2,'wikidata',$3,$4)
           ON CONFLICT (entity_table, entity_id, scheme) DO NOTHING`, [m.table, m.id, m.qid, SOURCE_ID]);
      }
      await c.query(`UPDATE econ.sources SET last_accessed_at = now() WHERE source_id = $1`, [SOURCE_ID]);
    });
    return { contentSha256: sha, recordsSeen: seen, recordsWritten: written, message: `${finalMatches.length} thực thể khớp, ${written} tên mới/đổi`, details };
  },
};
