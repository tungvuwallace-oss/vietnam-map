// Tìm địa điểm. Có OPENSEARCH_URL thì dùng OpenSearch (chỉ mục do `npm run index` tạo),
// không có hoặc OpenSearch lỗi thì tìm thẳng trên PostgreSQL bằng pg_trgm.

import type { Db } from './db.ts';
import { config } from './config.ts';

export interface Hit {
  id: number;
  name: string;
  address?: string;
  province?: string;
  category: string;
  subcategory?: string;
  verified: boolean;
  location: { lat: number; lon: number };
}

export const INDEX = 'vnmap-places';

export async function searchPlaces(db: Db, normalized: string, near: { lat: number; lng: number } | undefined, limit: number): Promise<Hit[]> {
  if (config.opensearchUrl) {
    try {
      return await searchOpenSearch(normalized, near, limit);
    } catch {
      /* rơi xuống PostgreSQL */
    }
  }
  return searchPostgres(db, normalized, near, limit);
}

export function openSearchQuery(normalized: string, near: { lat: number; lng: number } | undefined, limit: number) {
  const functions: unknown[] = [{ filter: { term: { verified: true } }, weight: 1.3 }];
  if (near) functions.push({ gauss: { location: { origin: { lat: near.lat, lon: near.lng }, scale: '5km', offset: '500m', decay: 0.5 } }, weight: 2 });
  return {
    size: limit,
    query: {
      function_score: {
        query: {
          bool: {
            must: [{ multi_match: { query: normalized, fields: ['name_ascii^3', 'name_ascii.edge^2', 'address_ascii', 'province_ascii'], fuzziness: 'AUTO', operator: 'and' } }],
            should: [{ match_phrase_prefix: { name_ascii: { query: normalized, boost: 4 } } }],
          },
        },
        functions,
        score_mode: 'multiply',
        boost_mode: 'multiply',
      },
    },
  };
}

async function searchOpenSearch(normalized: string, near: { lat: number; lng: number } | undefined, limit: number): Promise<Hit[]> {
  const res = await fetch(`${config.opensearchUrl}/${INDEX}/_search`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(openSearchQuery(normalized, near, limit)),
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) throw new Error(`OpenSearch ${res.status}`);
  const data = (await res.json()) as any;
  return data.hits.hits.map((h: any) => {
    const s = h._source;
    return { id: s.id, name: s.name, address: s.address ?? undefined, province: s.province ?? undefined, category: s.category, subcategory: s.subcategory ?? undefined, verified: s.verified, location: s.location };
  });
}

async function searchPostgres(db: Db, normalized: string, near: { lat: number; lng: number } | undefined, limit: number): Promise<Hit[]> {
  const params: unknown[] = [normalized, `%${normalized.replace(/[%_\\]/g, '\\$&')}%`, limit];
  let distance = '0';
  if (near) {
    params.push(near.lng, near.lat);
    // Điểm gần được cộng điểm: giảm dần theo km, tối đa +0.5
    distance = `0.5 / (1 + ST_Distance(geom::geography, ST_SetSRID(ST_MakePoint($4, $5), 4326)::geography) / 2000)`;
  }
  const r = await db.query(
    `SELECT id, name, address, province, category, subcategory, verified, ST_Y(geom) AS lat, ST_X(geom) AS lon
     FROM app.places
     WHERE NOT hidden AND (name_ascii % $1 OR name_ascii LIKE $2)
     ORDER BY (similarity(name_ascii, $1) + CASE WHEN name_ascii LIKE $2 THEN 0.3 ELSE 0 END
               + CASE WHEN verified THEN 0.1 ELSE 0 END + ${distance}) DESC
     LIMIT $3`, params);
  return r.rows.map((x) => ({
    id: Number(x.id), name: x.name, address: x.address ?? undefined, province: x.province ?? undefined,
    category: x.category, subcategory: x.subcategory ?? undefined, verified: x.verified, location: { lat: x.lat, lon: x.lon },
  }));
}
