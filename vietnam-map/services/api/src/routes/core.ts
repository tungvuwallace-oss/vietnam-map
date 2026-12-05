// Endpoint của MVP (Giai đoạn 1): tìm kiếm, tra ngược, địa điểm, chỉ đường, đóng góp, duyệt đóng góp.

import type { FastifyInstance } from 'fastify';
import {
  normalizeQuery, isTravelMode, buildValhallaRoute, decodePolyline, routeInstruction, isLang,
  assessRisk, validateContribution, type ValhallaManeuver, type Lang,
} from '@vnmap/core';
import type { Db } from '../db.ts';
import { config } from '../config.ts';
import { HttpError, lngLat, num, type Query } from '../params.ts';
import { requireAdmin } from '../auth.ts';
import { searchPlaces } from '../search.ts';

export async function coreRoutes(app: FastifyInstance, { db }: { db: Db }) {
  app.get('/health', async () => {
    await db.query('SELECT 1');
    return { ok: true };
  });

  app.get('/search', async (req) => {
    const q = req.query as Query;
    const text = (q.q ?? '').trim();
    if (text.length < 2) throw new HttpError(400, 'Nhập ít nhất 2 ký tự');
    if (text.length > 200) throw new HttpError(400, 'Câu tìm kiếm quá dài');
    const lat = num(q, 'lat', { min: -90, max: 90 });
    const lng = num(q, 'lng', { min: -180, max: 180 });
    const lim = num(q, 'limit', { min: 1, max: 30, def: 8 })!;
    const results = await searchPlaces(db, normalizeQuery(text), lat !== undefined && lng !== undefined ? { lat, lng } : undefined, lim);
    return { results };
  });

  app.get('/reverse', async (req) => {
    const q = req.query as Query;
    const lat = num(q, 'lat', { min: -90, max: 90 });
    const lng = num(q, 'lng', { min: -180, max: 180 });
    if (lat === undefined || lng === undefined) throw new HttpError(400, 'Cần lat và lng');
    const pt = 'ST_SetSRID(ST_MakePoint($1, $2), 4326)';
    // Địa điểm trong 25 m
    const place = await db.query(
      `SELECT id, name FROM app.places WHERE NOT hidden AND ST_DWithin(geom::geography, ${pt}::geography, 25)
       ORDER BY geom <-> ${pt} LIMIT 1`, [lng, lat]);
    const address = await optional(db,
      `SELECT housenumber, street FROM osm.addresses WHERE ST_DWithin(geom::geography, ${pt}::geography, 60)
       ORDER BY geom <-> ${pt} LIMIT 1`, [lng, lat]);
    const admin = await optional(db,
      `SELECT name, admin_level AS level FROM osm.admin_areas WHERE ST_Intersects(geom, ${pt}) ORDER BY admin_level DESC`, [lng, lat]);
    return { place: place.rows[0] ?? null, address: address?.[0] ?? null, admin: admin ?? null };
  });

  app.get('/places/:id', async (req) => {
    const id = Number((req.params as { id: string }).id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'id không hợp lệ');
    const r = await db.query(
      `SELECT p.id, p.name, p.category, p.subcategory, p.address, p.province, p.phone, p.website, p.opening_hours, p.verified,
              ST_Y(p.geom) AS lat, ST_X(p.geom) AS lng,
              (SELECT json_agg(json_build_object('name', o.name, 'stars', o.stars)) FROM app.ocop_products o WHERE o.place_id = p.id) AS ocop
       FROM app.places p WHERE p.id = $1 AND NOT p.hidden`, [id]);
    if (!r.rows[0]) throw new HttpError(404, 'Không tìm thấy địa điểm');
    return r.rows[0];
  });

  app.get('/route', async (req) => {
    const q = req.query as Query;
    const from = lngLat(q.from, 'from');
    const to = lngLat(q.to, 'to');
    const mode = q.mode ?? 'motorbike';
    if (!isTravelMode(mode)) throw new HttpError(400, 'mode phải là car, motorbike, bike hoặc foot');
    const body = buildValhallaRoute({ lng: from[0], lat: from[1] }, { lng: to[0], lat: to[1] }, mode);
    let res: Response;
    try {
      res = await fetch(`${config.valhallaUrl}/route`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new HttpError(503, 'Máy chủ chỉ đường chưa sẵn sàng');
    }
    const data = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) throw new HttpError(res.status === 400 ? 404 : 502, data?.error_code === 442 ? 'Không tìm được đường đi giữa hai điểm' : 'Không tìm được đường đi');
    const trips = [data.trip, ...(data.alternates ?? []).map((a: any) => a.trip)].filter(Boolean);
    const lang = isLang(q.lang) ? q.lang : 'vi';
    return { routes: trips.map((t) => toRoute(t, lang)) };
  });

  app.post('/contributions', async (req, reply) => {
    const body = (req.body ?? {}) as { kind?: unknown; payload?: unknown; deviceId?: unknown };
    const v = validateContribution(body.kind, body.payload);
    if (!v.ok) return reply.code(400).send({ errors: v.errors });
    const payload = body.payload as Record<string, unknown>;
    const kind = body.kind as Parameters<typeof assessRisk>[0]['kind'];
    const device = typeof body.deviceId === 'string' ? body.deviceId.slice(0, 64) : null;
    const approved = device
      ? Number((await db.query(`SELECT count(*) FROM app.contributions WHERE created_by = $1 AND status = 'approved'`, [device])).rows[0].count)
      : 0;
    const risk = assessRisk({ kind, payload, approvedCount: approved });
    const hasPoint = typeof payload.lat === 'number' && typeof payload.lng === 'number';
    const r = await db.query(
      `INSERT INTO app.contributions (kind, place_id, payload, geom, risk, created_by)
       VALUES ($1, $2, $3, CASE WHEN $4::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($4, $5), 4326) END, $6, $7)
       RETURNING id, risk, status`,
      [kind, typeof payload.placeId === 'number' ? payload.placeId : null, payload,
       hasPoint ? payload.lng : null, hasPoint ? payload.lat : null, risk, device]);
    return reply.code(201).send(r.rows[0]);
  });

  app.get('/admin/contributions', { preHandler: requireAdmin }, async () => {
    const r = await db.query(
      `SELECT id, kind, place_id, payload, risk, status, created_at, ST_Y(geom) AS lat, ST_X(geom) AS lng
       FROM app.contributions WHERE status = 'pending'
       ORDER BY CASE risk WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, created_at LIMIT 200`);
    return { results: r.rows };
  });

  app.post('/admin/contributions/:id/review', { preHandler: requireAdmin }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    const { decision, note } = (req.body ?? {}) as { decision?: string; note?: string };
    if (decision !== 'approved' && decision !== 'rejected') throw new HttpError(400, 'decision phải là approved hoặc rejected');
    const r = await db.query(
      `UPDATE app.contributions SET status = $2, review_note = $3, reviewer = 'admin', reviewed_at = now()
       WHERE id = $1 AND status = 'pending' RETURNING id`, [id, decision, note ?? null]);
    if (!r.rows[0]) throw new HttpError(404, 'Không có đóng góp đang chờ với id này');
    return { ok: true };
  });
}

function toRoute(trip: any, lang: Lang) {
  const legs: any[] = trip.legs ?? [];
  const coordinates = legs.flatMap((l) => decodePolyline(l.shape, 6));
  return {
    distanceKm: trip.summary?.length ?? 0,
    durationS: trip.summary?.time ?? 0,
    geometry: { type: 'LineString' as const, coordinates },
    steps: legs.flatMap((l) => (l.maneuvers ?? []).map((m: ValhallaManeuver) => ({ text: routeInstruction(m, lang), distanceKm: m.length, durationS: m.time }))),
  };
}

/** Truy vấn bảng osm.* — trả null nếu chưa nhập OSM (bảng chưa tồn tại). */
async function optional(db: Db, sql: string, params: unknown[]): Promise<any[] | null> {
  try {
    return (await db.query(sql, params)).rows;
  } catch (e: any) {
    if (e?.code === '42P01') return null;
    throw e;
  }
}
