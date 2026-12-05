// Wikidata (CC0) — nhãn vi/en/zh/ja/ko cho 34 tỉnh/thành và cho khu công nghiệp đã có trong CSDL.
// Chỉ ghi tên khi khớp CHẮC CHẮN (đúng một bản ghi); không tạo bản ghi mới, không lấy toạ độ từ Wikidata.

import { matchProvince, normalizeName } from '@vnmap/core';
import { withTx } from '../../db.ts';
import { parseWikidataBindings, stableHash, zoneCoreKey, type WikidataItem } from '../parsers.ts';
import type { SyncAdapter, SyncContext } from '../types.ts';

const ENDPOINT = 'https://query.wikidata.org/sparql';
const SOURCE_ID = 'SRC-WIKIDATA';
const LANGS = ['vi', 'en', 'zh', 'ja', 'ko'] as const;

const labelOptionals = ['vi', 'en', 'ja', 'ko', 'zh', 'zh-cn', 'zh-hans']
  .map((l) => `OPTIONAL { ?item rdfs:label ?${l.replace('-', '_')} FILTER(lang(?${l.replace('-', '_')}) = "${l}") }`).join('\n  ');

// Q2824648 = tỉnh của Việt Nam; Q1381899 = thành phố trực thuộc trung ương. Bỏ thực thể đã giải thể (P576).
export const PROVINCE_QUERY = `SELECT ?item ?vi ?en ?ja ?ko ?zh ?zh_cn ?zh_hans WHERE {
  VALUES ?cls { wd:Q2824648 wd:Q1381899 }
  ?item wdt:P31 ?cls .
  FILTER NOT EXISTS { ?item wdt:P576 ?dissolved }
  ${labelOptionals}
}`;

// Q1662011 = khu công nghiệp; Q881 = Việt Nam.
export const PARK_QUERY = `SELECT ?item ?vi ?en ?ja ?ko ?zh ?zh_cn ?zh_hans WHERE {
  ?item wdt:P31 wd:Q1662011 ; wdt:P17 wd:Q881 .
  ${labelOptionals}
}`;

async function sparql(ctx: SyncContext, query: string, name: string): Promise<WikidataItem[]> {
  const r = await ctx.fetcher.fetch(`${ENDPOINT}?query=${encodeURIComponent(query)}`, {
    headers: { accept: 'application/sparql-results+json' }, rawName: `${name}.json`, timeoutMs: 120_000,
  });
  return parseWikidataBindings(r.text);
}

export const wikidataLabels: SyncAdapter = {
  id: 'wikidata-labels',
  sourceId: SOURCE_ID,
  title: 'Nhãn đa ngữ tỉnh/thành và KCN (Wikidata, CC0)',
  intervalHours: 24 * 7,
  async run(ctx) {
    const provinces = await sparql(ctx, PROVINCE_QUERY, 'provinces');
    const parks = await sparql(ctx, PARK_QUERY, 'industrial-parks');
    const sha = stableHash({ provinces, parks });
    const seen = provinces.length + parks.length;
    if (sha === ctx.state.content_sha256) return { contentSha256: sha, unchanged: true, recordsSeen: seen, recordsWritten: 0 };

    const areas = (await ctx.db.query('SELECT province_id, province_name FROM econ.admin_areas')).rows;
    const assets = (await ctx.db.query(
      `SELECT id, name FROM econ.industrial_assets WHERE verification_status <> 'rejected' AND merged_into IS NULL`)).rows;
    const byCore = new Map<string, string[]>();
    for (const a of assets) {
      const k = `${normalizeName(a.name).startsWith('cum') ? 'ccn' : 'kcn'}|${zoneCoreKey(a.name)}`;
      byCore.set(k, [...(byCore.get(k) ?? []), a.id]);
    }

    const matches: Array<{ table: 'admin_areas' | 'industrial_assets'; id: string; item: WikidataItem }> = [];
    const claimed = new Map<string, number>();
    for (const p of provinces) {
      const id = matchProvince(p.labels.vi, areas);
      if (id) { matches.push({ table: 'admin_areas', id, item: p }); claimed.set(id, (claimed.get(id) ?? 0) + 1); }
    }
    for (const k of parks) {
      if (!k.labels.vi) continue;
      const core = zoneCoreKey(k.labels.vi);
      if (!core) continue;
      const ids = byCore.get(`kcn|${core}`) ?? [];
      if (ids.length === 1) matches.push({ table: 'industrial_assets', id: ids[0]!, item: k });
    }
    // Nếu hai thực thể Wikidata cùng khớp một tỉnh (vd tỉnh cũ chưa gắn P576) → bỏ cả hai, không đoán.
    const finalMatches = matches.filter((m) => m.table !== 'admin_areas' || claimed.get(m.id) === 1);
    const ambiguous = [...claimed].filter(([, n]) => n > 1).map(([id]) => id);
    const details = { provinces_from_wikidata: provinces.length, provinces_matched: finalMatches.filter((m) => m.table === 'admin_areas').length, ambiguous_provinces: ambiguous, parks_from_wikidata: parks.length, parks_matched: finalMatches.filter((m) => m.table === 'industrial_assets').length };
    if (ctx.dryRun) return { contentSha256: sha, recordsSeen: seen, recordsWritten: 0, details };

    const collectedAt = new Date().toISOString();
    let written = 0;
    await withTx(ctx.db, ctx.actor, 'sync wikidata-labels', async (c) => {
      for (const m of finalMatches) {
        const url = `https://www.wikidata.org/wiki/${m.item.qid}`;
        for (const lang of LANGS) {
          const name = m.item.labels[lang];
          if (!name) continue;
          const r = await c.query(
            `INSERT INTO econ.i18n_names (entity_table, entity_id, lang, name, source_id, source_url, collected_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7)
             ON CONFLICT (entity_table, entity_id, lang, source_id) DO UPDATE SET name = EXCLUDED.name, source_url = EXCLUDED.source_url, collected_at = EXCLUDED.collected_at
             WHERE econ.i18n_names.name IS DISTINCT FROM EXCLUDED.name`,
            [m.table, m.id, lang, name, SOURCE_ID, url, collectedAt]);
          written += r.rowCount ?? 0;
        }
        await c.query(
          `INSERT INTO econ.external_ids (entity_table, entity_id, scheme, external_id, source_id) VALUES ($1,$2,'wikidata',$3,$4)
           ON CONFLICT (entity_table, entity_id, scheme) DO NOTHING`, [m.table, m.id, m.item.qid, SOURCE_ID]);
      }
      await c.query(`UPDATE econ.sources SET last_accessed_at = now() WHERE source_id = $1`, [SOURCE_ID]);
    });
    return { contentSha256: sha, recordsSeen: seen, recordsWritten: written, message: `${finalMatches.length} thực thể khớp, ${written} tên mới/đổi`, details };
  },
};
