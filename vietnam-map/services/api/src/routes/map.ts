// API lớp bản đồ kinh tế (công khai, chỉ đọc).

import type { FastifyInstance } from 'fastify';
import type { Db } from '../db.ts';
import { HttpError, type Query } from '../params.ts';
import { ocopEntitiesFC, ocopProducts, industrialFC, industrialBoundariesFC, ocopEntityDetail, industrialDetail, econSearch, coverage } from '../econ/queries.ts';
import { exportCsv, exportGeoJSON, EXPORT_LAYERS, type ExportLayer } from '../econ/export.ts';

export async function mapRoutes(app: FastifyInstance, { db }: { db: Db }) {
  const cache = (reply: any, s = 60) => reply.header('cache-control', `public, max-age=${s}`);

  app.get('/api/map/ocop/entities', async (req, reply) => { cache(reply); return ocopEntitiesFC(db, req.query as Query); });
  app.get('/api/map/ocop/entities/:id', async (req) => ocopEntityDetail(db, (req.params as any).id));
  app.get('/api/map/ocop/products', async (req, reply) => { cache(reply); return ocopProducts(db, req.query as Query); });
  app.get('/api/map/industrial-parks', async (req, reply) => { cache(reply); return industrialFC(db, req.query as Query, 'industrial_park'); });
  app.get('/api/map/industrial-clusters', async (req, reply) => { cache(reply); return industrialFC(db, req.query as Query, 'industrial_cluster'); });
  app.get('/api/map/industrial-boundaries', async (req, reply) => { cache(reply); return industrialBoundariesFC(db, req.query as Query); });
  app.get('/api/map/industrial/:id', async (req) => industrialDetail(db, (req.params as any).id, req.query as Query));
  app.get('/api/map/search', async (req) => econSearch(db, req.query as Query));
  app.get('/api/map/coverage', async () => coverage(db));

  app.get('/api/map/export/:file', async (req, reply) => {
    const file = (req.params as { file: string }).file;
    const m = file.match(/^([a-z-]+)\.(geojson|csv)$/);
    if (!m || !(EXPORT_LAYERS as readonly string[]).includes(m[1]!)) throw new HttpError(404, `Lớp xuất không hợp lệ. Có: ${EXPORT_LAYERS.join(', ')} (.geojson hoặc .csv)`);
    const layer = m[1] as ExportLayer;
    reply.header('content-disposition', `attachment; filename="vnmap-${file}"`);
    if (m[2] === 'csv') return reply.type('text/csv; charset=utf-8').send(await exportCsv(db, layer));
    const fc = await exportGeoJSON(db, layer);
    if (!fc) throw new HttpError(404, `Lớp ${layer} chỉ xuất được CSV`);
    return reply.type('application/geo+json').send(JSON.stringify(fc));
  });
}
