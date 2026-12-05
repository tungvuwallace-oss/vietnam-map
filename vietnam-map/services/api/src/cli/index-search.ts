// Đổ app.places sang OpenSearch (chỉ mục vnmap-places). Chạy: make index
// Không có OPENSEARCH_URL thì API tự tìm trên PostgreSQL — script này chỉ làm mới sự kiện địa điểm.

import { config } from '../config.ts';
import { createPool } from '../db.ts';
import { INDEX } from '../search.ts';

const os = config.opensearchUrl || 'http://localhost:9200';
const db = createPool(config.databaseUrl);

async function req(method: string, p: string, body?: unknown, ndjson = false) {
  const res = await fetch(`${os}${p}`, {
    method,
    headers: { 'content-type': ndjson ? 'application/x-ndjson' : 'application/json' },
    body: body === undefined ? undefined : ndjson ? (body as string) : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as any;
  if (!res.ok && res.status !== 404) throw new Error(`${method} ${p}: ${res.status} ${JSON.stringify(data).slice(0, 300)}`);
  return data;
}

async function main() {
  const fresh = `${INDEX}-${Date.now()}`;
  await req('PUT', `/${fresh}`, {
    settings: {
      analysis: {
        filter: { edge: { type: 'edge_ngram', min_gram: 2, max_gram: 15 } },
        analyzer: {
          vn: { tokenizer: 'standard', filter: ['lowercase', 'asciifolding'] },
          vn_edge: { tokenizer: 'standard', filter: ['lowercase', 'asciifolding', 'edge'] },
        },
      },
    },
    mappings: {
      properties: {
        id: { type: 'long' }, name: { type: 'text', analyzer: 'vn' },
        name_ascii: { type: 'text', analyzer: 'vn', fields: { edge: { type: 'text', analyzer: 'vn_edge', search_analyzer: 'vn' } } },
        address_ascii: { type: 'text', analyzer: 'vn' }, province_ascii: { type: 'text', analyzer: 'vn' },
        category: { type: 'keyword' }, subcategory: { type: 'keyword' }, verified: { type: 'boolean' }, location: { type: 'geo_point' },
      },
    },
  });

  const cursor = await db.connect();
  let n = 0, lastId = 0;
  try {
    for (;;) {
      const rows = (await cursor.query(
        `SELECT id, name, name_ascii, address, app.vn_ascii(address) AS address_ascii, province, app.vn_ascii(province) AS province_ascii,
                category, subcategory, verified, ST_Y(geom) AS lat, ST_X(geom) AS lon
         FROM app.places WHERE NOT hidden AND id > $1 ORDER BY id LIMIT 5000`, [lastId])).rows;
      if (!rows.length) break;
      const body = rows.map((r) => {
        const { lat, lon, ...doc } = r;
        return `${JSON.stringify({ index: { _index: fresh, _id: String(r.id) } })}\n${JSON.stringify({ ...doc, id: Number(r.id), location: { lat, lon } })}`;
      }).join('\n') + '\n';
      const res = await req('POST', '/_bulk', body, true);
      if (res.errors) throw new Error('Bulk có lỗi: ' + JSON.stringify(res.items.find((i: any) => i.index?.error)).slice(0, 300));
      n += rows.length;
      lastId = Number(rows[rows.length - 1].id);
      process.stdout.write(`\r  ${n} địa điểm`);
    }
  } finally {
    cursor.release();
  }
  // Chuyển alias sang chỉ mục mới rồi xoá chỉ mục cũ — không gián đoạn tìm kiếm.
  const old = Object.keys(await req('GET', `/_alias/${INDEX}`).catch(() => ({}))).filter((k) => k !== 'error' && k !== 'status');
  await req('POST', '/_aliases', { actions: [...old.map((i) => ({ remove: { index: i, alias: INDEX } })), { add: { index: fresh, alias: INDEX } }] });
  for (const i of old) await req('DELETE', `/${i}`);
  console.log(`\n✓ Đã đổ ${n} địa điểm vào ${fresh} (alias ${INDEX})`);
}

main().catch((e) => { console.error(`✗ ${e.message}`); process.exitCode = 1; }).finally(() => db.end());
