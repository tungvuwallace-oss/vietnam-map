// OpenStreetMap (ODbL) qua Overpass — vùng landuse=industrial có tên kiểu KCN/CCN/KCX.
// Kết quả CHỈ là ứng viên (econ.osm_industrial_candidates) để người duyệt gắn vào khu đã có;
// không tạo khu mới, không công bố ranh giới khi chưa duyệt. Tên name:en/zh/ja/ko được giữ trong tags.

import { withTx } from '../../db.ts';
import { parseOverpass, stableHash } from '../parsers.ts';
import type { SyncAdapter } from '../types.ts';

const ENDPOINT = 'https://overpass-api.de/api/interpreter';
const SOURCE_ID = 'SRC-OSM';

export const OVERPASS_QUERY = `[out:json][timeout:180];
area["ISO3166-1"="VN"][admin_level=2]->.vn;
nwr["landuse"="industrial"]["name"~"^(Khu công nghiệp|KCN|Cụm công nghiệp|CCN|Khu chế xuất|KCX)",i](area.vn);
out tags center;`;

export const osmIndustrial: SyncAdapter = {
  id: 'osm-industrial',
  sourceId: SOURCE_ID,
  title: 'Ứng viên KCN/CCN từ OpenStreetMap (Overpass)',
  intervalHours: 24 * 7,
  async run(ctx) {
    const r = await ctx.fetcher.fetch(ENDPOINT, {
      method: 'POST', body: `data=${encodeURIComponent(OVERPASS_QUERY)}`,
      headers: { 'content-type': 'application/x-www-form-urlencoded' }, rawName: 'overpass-industrial.json', timeoutMs: 240_000,
    });
    const cands = parseOverpass(r.text);
    const sha = stableHash(cands);
    if (sha === ctx.state.content_sha256) return { contentSha256: sha, unchanged: true, recordsSeen: cands.length, recordsWritten: 0 };
    if (ctx.dryRun) return { contentSha256: sha, recordsSeen: cands.length, recordsWritten: 0 };
    const collectedAt = new Date().toISOString();
    let written = 0;
    await withTx(ctx.db, ctx.actor, 'sync osm-industrial', async (c) => {
      for (const k of cands) {
        const res = await c.query(
          `INSERT INTO econ.osm_industrial_candidates (osm_key, name, tags, geom, source_id, collected_at)
           VALUES ($1, $2, $3, CASE WHEN $4::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($5::float8, $4::float8), 4326) END, $6, $7)
           ON CONFLICT (osm_key) DO UPDATE SET name = EXCLUDED.name, tags = EXCLUDED.tags, geom = EXCLUDED.geom, collected_at = EXCLUDED.collected_at
           WHERE econ.osm_industrial_candidates.tags IS DISTINCT FROM EXCLUDED.tags`,
          [k.key, k.name, k.tags, k.lat, k.lng, SOURCE_ID, collectedAt]);
        written += res.rowCount ?? 0;
      }
    });
    return { contentSha256: sha, recordsSeen: cands.length, recordsWritten: written, message: `${cands.length} ứng viên, ${written} mới/đổi` };
  },
};
