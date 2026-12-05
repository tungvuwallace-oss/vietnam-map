import Fastify from 'fastify';
import cors from '@fastify/cors';
import type { Db } from './db.ts';
import { config } from './config.ts';
import { HttpError } from './params.ts';
import { coreRoutes } from './routes/core.ts';
import { mapRoutes } from './routes/map.ts';
import { econAdminRoutes } from './routes/econAdmin.ts';

export async function buildApp(db: Db, opts: { logger?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? false });
  await app.register(cors, {
    origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(','),
    methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['content-type', 'authorization', 'x-reviewer'],
  });
  app.addContentTypeParser(['text/csv', 'text/plain'], { parseAs: 'string', bodyLimit: 20 * 1024 * 1024 }, (_req, body, done) => done(null, body));

  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof HttpError) return reply.code(err.statusCode).send({ error: err.message });
    if (err.validation || err.statusCode === 400) return reply.code(400).send({ error: err.message });
    if (err.statusCode === 413) return reply.code(413).send({ error: 'Dữ liệu gửi lên quá lớn' });
    req.log.error(err);
    return reply.code(500).send({ error: 'Lỗi máy chủ' });
  });

  await app.register(coreRoutes, { db });
  await app.register(mapRoutes, { db });
  await app.register(econAdminRoutes, { db });
  return app;
}
