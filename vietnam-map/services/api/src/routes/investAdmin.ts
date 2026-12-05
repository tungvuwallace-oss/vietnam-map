// Quản trị: yêu cầu nhà đầu tư (chuyển tiếp/đóng/xoá theo yêu cầu) và đồng bộ nguồn.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../db.ts';
import { HttpError, type Query } from '../params.ts';
import { requireAdmin, reviewerOf } from '../auth.ts';
import { runSync, syncStatus, findSyncAdapter } from '../sync/runner.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const STATUSES = ['new', 'forwarded', 'answered', 'closed', 'spam'];
const running = new Set<string>();

export async function investAdminRoutes(app: FastifyInstance, { db, rawDir }: { db: Db; rawDir?: string }) {
  app.addHook('preHandler', requireAdmin);

  app.get('/admin/invest/inquiries', async (req) => {
    const q = req.query as Query;
    const status = q.status && STATUSES.includes(q.status) ? q.status : null;
    const rows = (await db.query(
      `SELECT i.*, CASE i.target_type WHEN 'province' THEN a.province_name ELSE ia.name END AS target_name
       FROM econ.investor_inquiries i
       LEFT JOIN econ.admin_areas a ON i.target_type = 'province' AND a.province_id = i.target_id
       LEFT JOIN econ.industrial_assets ia ON i.target_type = 'industrial_asset' AND ia.id = i.target_id
       WHERE ($1::text IS NULL OR i.status = $1) ORDER BY i.created_at DESC LIMIT 500`, [status])).rows;
    return { results: rows };
  });

  app.patch('/admin/invest/inquiries/:id', async (req) => {
    const id = Number((req.params as any).id);
    const b = (req.body ?? {}) as { status?: string; forwarded_to?: string; admin_note?: string };
    if (b.status && !STATUSES.includes(b.status)) throw new HttpError(400, `status phải là: ${STATUSES.join(', ')}`);
    const r = await db.query(
      `UPDATE econ.investor_inquiries SET status = coalesce($2, status), forwarded_to = coalesce($3, forwarded_to),
         admin_note = coalesce($4, admin_note), updated_at = now() WHERE id = $1 RETURNING *`,
      [id, b.status ?? null, b.forwarded_to?.slice(0, 200) ?? null, b.admin_note ? `${b.admin_note.slice(0, 2000)} — ${reviewerOf(req)}` : null]);
    if (!r.rows[0]) throw new HttpError(404, 'Không có yêu cầu này');
    return r.rows[0];
  });

  // Xoá theo yêu cầu của chủ thể dữ liệu (quyền xoá dữ liệu cá nhân).
  app.delete('/admin/invest/inquiries/:id', async (req, reply) => {
    const r = await db.query(`DELETE FROM econ.investor_inquiries WHERE id = $1`, [Number((req.params as any).id)]);
    if (!r.rowCount) throw new HttpError(404, 'Không có yêu cầu này');
    return reply.code(204).send();
  });

  app.get('/admin/sync', async () => ({
    adapters: await syncStatus(db),
    runs: (await db.query(
      `SELECT id, adapter, trigger, started_at, finished_at, status, http_requests, records_seen, records_written, batch_ids, message
       FROM econ.sync_runs ORDER BY started_at DESC LIMIT 50`)).rows,
  }));

  // Chạy một adapter ngay (nền). Kết quả xem ở GET /admin/sync.
  app.post('/admin/sync/:adapter', async (req, reply) => {
    const id = (req.params as any).adapter as string;
    if (!findSyncAdapter(id)) throw new HttpError(404, 'Không có adapter này');
    if (running.has(id)) throw new HttpError(409, 'Adapter đang chạy');
    running.add(id);
    const dryRun = (req.query as Query).dry_run === 'true';
    runSync(db, [id], { trigger: 'api', dryRun, actor: `${reviewerOf(req)}/sync`, rawDir: rawDir ?? path.join(ROOT, 'data/raw/sync'), log: (m) => req.log.info(m) })
      .catch((e) => req.log.error(e))
      .finally(() => running.delete(id));
    return reply.code(202).send({ started: id, dry_run: dryRun });
  });
}
