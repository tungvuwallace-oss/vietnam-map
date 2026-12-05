// API quản trị dữ liệu kinh tế: nhập CSV, xuất bản lô, hàng đợi duyệt, sửa/gộp/loại/xác minh lại có audit.

import type { FastifyInstance } from 'fastify';
import { ECON_KINDS, VERIFICATION_STATUSES, type EconKind, type VerificationStatus } from '@vnmap/core';
import type { Db } from '../db.ts';
import { HttpError, type Query } from '../params.ts';
import { requireAdmin, reviewerOf } from '../auth.ts';
import { stageCsv, publishBatch, discardBatch } from '../econ/importer.ts';
import { listReview, resolveReview, getRecord, correctRecord, setVerification, assertTable, type Resolution } from '../econ/review.ts';

export async function econAdminRoutes(app: FastifyInstance, { db }: { db: Db }) {
  app.addHook('preHandler', requireAdmin);

  // Nhập CSV: body text/csv, ?file=ocop_entities.csv&kind=...
  app.post('/admin/econ/import', { bodyLimit: 20 * 1024 * 1024 }, async (req, reply) => {
    const q = req.query as Query;
    const text = typeof req.body === 'string' ? req.body : '';
    if (!text.trim()) throw new HttpError(400, 'Gửi nội dung CSV trong body (content-type: text/csv)');
    if (q.kind && !(ECON_KINDS as string[]).includes(q.kind)) throw new HttpError(400, `kind phải là một trong: ${ECON_KINDS.join(', ')}`);
    try {
      const r = await stageCsv(db, { text, fileName: q.file ?? `${q.kind ?? 'upload'}.csv`, kind: q.kind as EconKind | undefined, actor: reviewerOf(req) });
      if (q.publish === 'true' && r.valid > 0) return reply.code(201).send({ ...r, publish: await publishBatch(db, r.batchId, reviewerOf(req)) });
      return reply.code(201).send(r);
    } catch (e: any) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(400, e.message);
    }
  });

  app.get('/admin/econ/batches', async () => ({
    results: (await db.query(`SELECT * FROM econ.import_batches ORDER BY id DESC LIMIT 100`)).rows,
  }));

  app.get('/admin/econ/batches/:id', async (req) => {
    const id = Number((req.params as any).id);
    const batch = (await db.query(`SELECT * FROM econ.import_batches WHERE id = $1`, [id])).rows[0];
    if (!batch) throw new HttpError(404, 'Không có lô này');
    const rows = (await db.query(`SELECT row_no, record_id, status, errors, warnings FROM econ.staging_rows WHERE batch_id = $1 ORDER BY row_no LIMIT 2000`, [id])).rows;
    return { batch, rows };
  });

  app.post('/admin/econ/batches/:id/publish', async (req) => {
    try { return await publishBatch(db, Number((req.params as any).id), reviewerOf(req)); }
    catch (e: any) { throw new HttpError(409, e.message); }
  });

  app.post('/admin/econ/batches/:id/discard', async (req) => {
    try { await discardBatch(db, Number((req.params as any).id), reviewerOf(req)); return { ok: true }; }
    catch (e: any) { throw new HttpError(409, e.message); }
  });

  app.get('/admin/econ/review', async (req) => {
    const q = req.query as Query;
    return listReview(db, { status: q.status, type: q.type, table: q.table, limit: q.limit ? Number(q.limit) : undefined });
  });

  app.post('/admin/econ/review/:id/resolve', async (req) => {
    const body = (req.body ?? {}) as { resolution?: Resolution; note?: string; changes?: Record<string, unknown>; keep?: string };
    if (!body.resolution) throw new HttpError(400, 'Cần resolution');
    return resolveReview(db, Number((req.params as any).id), body as any, reviewerOf(req));
  });

  app.get('/admin/econ/records/:table/:id', async (req) => {
    const { table, id } = req.params as { table: string; id: string };
    assertTable(table);
    return getRecord(db, table, id);
  });

  app.patch('/admin/econ/records/:table/:id', async (req) => {
    const { table, id } = req.params as { table: string; id: string };
    assertTable(table);
    const { changes, note } = (req.body ?? {}) as { changes?: Record<string, unknown>; note?: string };
    return { record: await correctRecord(db, table, id, changes ?? {}, reviewerOf(req), note ?? null) };
  });

  app.post('/admin/econ/records/:table/:id/verification', async (req) => {
    const { table, id } = req.params as { table: string; id: string };
    assertTable(table);
    const { status, note } = (req.body ?? {}) as { status?: string; note?: string };
    if (!VERIFICATION_STATUSES.includes(status as VerificationStatus)) throw new HttpError(400, `status phải là: ${VERIFICATION_STATUSES.join(', ')}`);
    await setVerification(db, table, id, status as VerificationStatus, reviewerOf(req), note ?? null);
    return { ok: true };
  });
}
