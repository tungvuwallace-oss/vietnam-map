// Máy chủ đánh giá quán ăn: SQLite, không phụ thuộc thư viện ngoài.
import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { DatabaseSync } from 'node:sqlite';

const ROLES = ['tourist', 'local', 'reviewer'];
const MAX_BODY = 2_500_000, MAX_PHOTO = 600_000, HOURLY = 10;

interface Options { db: string; adminToken?: string; origin?: string; trustProxy?: boolean }

class Bad extends Error { constructor(public status: number, message: string) { super(message); } }

const text = (v: unknown, max: number, name: string, required = false): string => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (required && !s) throw new Bad(400, `Thiếu ${name}`);
  if (s.length > max) throw new Bad(400, `${name} quá dài`);
  return s;
};

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  const parts: Buffer[] = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > MAX_BODY) throw new Bad(413, 'Nội dung quá lớn'); parts.push(c); }
  try {
    const v = JSON.parse(Buffer.concat(parts).toString('utf8'));
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  } catch { /* báo lỗi bên dưới */ }
  throw new Bad(400, 'Dữ liệu không hợp lệ');
}

export function createApp(o: Options): Server {
  const db = new DatabaseSync(o.db);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS review (id TEXT PRIMARY KEY, place_id TEXT NOT NULL, place_name TEXT NOT NULL, role TEXT NOT NULL, author TEXT NOT NULL,
      stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5), dish TEXT NOT NULL, body TEXT NOT NULL, on_site INTEGER NOT NULL, reports INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS review_place ON review (place_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS photo (review_id TEXT NOT NULL REFERENCES review (id) ON DELETE CASCADE, n INTEGER NOT NULL, jpeg BLOB NOT NULL, PRIMARY KEY (review_id, n));`);
  const HIDE = 'reports < 5'; // đủ 5 lượt báo cáo thì tạm ẩn, chờ quản trị xem
  const list = db.prepare(`SELECT id, place_id placeId, role, author, stars, dish, body text, on_site onSite, created_at createdAt, (SELECT count(*) FROM photo WHERE review_id = id) photos
    FROM review WHERE place_id = ? AND ${HIDE} ORDER BY created_at DESC LIMIT 200`);
  const summary = db.prepare(`SELECT place_id id, count(*) n, round(avg(stars), 1) avg, max(created_at) last FROM review WHERE ${HIDE} GROUP BY place_id`);
  const dishes = db.prepare(`SELECT place_id id, dish, count(*) n FROM review WHERE ${HIDE} AND dish <> '' GROUP BY place_id, lower(dish) ORDER BY n`);
  const add = db.prepare('INSERT INTO review (id, place_id, place_name, role, author, stars, dish, body, on_site, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
  const addPhoto = db.prepare('INSERT INTO photo VALUES (?,?,?)');
  const hits = new Map<string, number[]>(); // chỉ trong bộ nhớ, không lưu địa chỉ IP

  const isAdmin = (req: IncomingMessage) => {
    const got = Buffer.from((req.headers.authorization ?? '').replace(/^Bearer /, '')), want = Buffer.from(o.adminToken ?? '');
    return want.length >= 12 && got.length === want.length && timingSafeEqual(got, want);
  };
  const limit = (req: IncomingMessage) => {
    const fwd = o.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').pop()!.trim() : '';
    const ip = fwd || req.socket.remoteAddress || '?', now = Date.now(), l = (hits.get(ip) ?? []).filter((t) => now - t < 3_600_000);
    if (l.length >= HOURLY) throw new Bad(429, 'Bạn gửi hơi nhanh. Hãy thử lại sau ít phút.');
    l.push(now); hits.set(ip, l);
    if (hits.size > 5000) for (const [k, v] of hits) if (now - v[v.length - 1]! > 3_600_000) hits.delete(k);
  };

  async function handle(req: IncomingMessage): Promise<{ status?: number; json?: unknown; jpeg?: Uint8Array }> {
    const u = new URL(req.url ?? '/', 'http://x'), m = u.pathname.match(/^\/reviews\/([\w-]{36})(?:\/(report|photos)(?:\/(\d))?)?$/);
    if (req.method === 'GET' && u.pathname === '/reviews') {
      const rows = list.all(text(u.searchParams.get('place'), 80, 'quán', true)) as any[];
      return { json: { reviews: rows.map((r) => ({ ...r, onSite: !!r.onSite })) } };
    }
    if (req.method === 'GET' && u.pathname === '/summary') {
      const top = new Map((dishes.all() as any[]).map((d) => [d.id, d.dish]));
      return { json: { places: (summary.all() as any[]).map((s) => ({ ...s, dish: top.get(s.id) ?? '' })) } };
    }
    if (req.method === 'POST' && u.pathname === '/reviews') {
      const b = await body(req), role = String(b.role), stars = Number(b.stars), id = String(b.id);
      if (!/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/.test(id)) throw new Bad(400, 'Mã đánh giá không hợp lệ');
      if (!ROLES.includes(role)) throw new Bad(400, 'Vai trò không hợp lệ');
      if (role === 'reviewer' && !isAdmin(req)) throw new Bad(403, 'Chỉ quản trị mới gắn được nhãn reviewer');
      if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new Bad(400, 'Điểm phải từ 1 đến 5');
      const photos = (Array.isArray(b.photos) ? b.photos : []).map((p) => Buffer.from(String(p), 'base64'));
      if (photos.length > 3 || photos.some((p) => p.length > MAX_PHOTO || p[0] !== 0xff || p[1] !== 0xd8)) throw new Bad(400, 'Tối đa 3 ảnh JPEG');
      const row = [text(b.placeId, 80, 'quán', true), text(b.placeName, 200, 'tên quán', true), role, text(b.author, 40, 'tên') || 'Ẩn danh', stars,
        text(b.dish, 60, 'món'), text(b.text, 1500, 'nhận xét'), b.onSite === true ? 1 : 0] as const;
      if (db.prepare('SELECT 1 FROM review WHERE id = ?').get(id)) return { json: { ok: true } }; // gửi lại do mất mạng
      limit(req);
      db.exec('BEGIN');
      try { add.run(id, ...row, new Date().toISOString()); photos.forEach((p, i) => addPhoto.run(id, i, p)); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
      return { status: 201, json: { ok: true } };
    }
    if (m && req.method === 'GET' && m[2] === 'photos' && m[3]) {
      const p = db.prepare(`SELECT jpeg FROM photo JOIN review ON id = review_id WHERE review_id = ? AND n = ? AND ${HIDE}`).get(m[1]!, +m[3]) as any;
      if (p) return { jpeg: p.jpeg };
    }
    if (m && req.method === 'POST' && m[2] === 'report') { limit(req); db.prepare('UPDATE review SET reports = reports + 1 WHERE id = ?').run(m[1]!); return { json: { ok: true } }; }
    if (m && req.method === 'DELETE' && !m[2]) {
      if (!isAdmin(req)) throw new Bad(401, 'Cần quyền quản trị');
      db.prepare('DELETE FROM review WHERE id = ?').run(m[1]!); return { json: { ok: true } };
    }
    throw new Bad(404, 'Không tìm thấy');
  }

  const server = createServer(async (req, res) => {
    res.setHeader('access-control-allow-origin', o.origin ?? '*');
    res.setHeader('access-control-allow-headers', 'content-type, authorization');
    res.setHeader('access-control-allow-methods', 'GET, POST, DELETE');
    res.setHeader('x-content-type-options', 'nosniff');
    if (req.method === 'OPTIONS') return void res.writeHead(204).end();
    try {
      const r = await handle(req);
      if (r.jpeg) return void res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=86400' }).end(r.jpeg);
      res.writeHead(r.status ?? 200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(r.json));
    } catch (e) {
      const known = e instanceof Bad;
      if (!known) console.error(e);
      res.writeHead(known ? e.status : 500, { 'content-type': 'application/json; charset=utf-8', connection: 'close' }).end(JSON.stringify({ error: known ? e.message : 'Máy chủ gặp lỗi' }));
    }
  });
  server.on('close', () => db.close());
  return server;
}
