import Fastify from 'fastify';
import cors from '@fastify/cors';
import type { Db } from './db.ts';
import { config } from './config.ts';
import { HttpError } from './params.ts';
import { coreRoutes } from './routes/core.ts';
import { mapRoutes } from './routes/map.ts';
import { econAdminRoutes } from './routes/econAdmin.ts';
import { investRoutes } from './routes/invest.ts';
import { investAdminRoutes } from './routes/investAdmin.ts';
import { bizRoutes } from './routes/biz.ts';
import { bizAdminRoutes } from './routes/bizAdmin.ts';
import { createMailer, type Mailer } from './biz/mailer.ts';

export async function buildApp(db: Db, opts: { logger?: boolean; rawDir?: string; mailer?: Mailer } = {}) {
  const app = Fastify({ logger: opts.logger ?? false });
  await app.register(cors, {
    origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(','),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['content-type', 'authorization', 'x-reviewer'],
  });
  app.addContentTypeParser(['text/csv', 'text/plain'], { parseAs: 'string', bodyLimit: 20 * 1024 * 1024 }, (_req, body, done) => done(null, body));

  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof HttpError) return reply.code(err.statusCode).send({ error: err.message });
    if (err.validation || err.statusCode === 400) return reply.code(400).send({ error: err.message });
    if (err.statusCode === 429) return reply.code(429).send({ error: err.message });
    if (err.statusCode === 413) return reply.code(413).send({ error: 'Dữ liệu gửi lên quá lớn' });
    req.log.error(err);
    return reply.code(500).send({ error: 'Lỗi máy chủ' });
  });

  await app.register(coreRoutes, { db });
  await app.register(mapRoutes, { db });
  await app.register(econAdminRoutes, { db });
  await app.register(investRoutes, { db });
  await app.register(investAdminRoutes, { db, rawDir: opts.rawDir });
  const mailer = opts.mailer ?? createMailer();
  await app.register(bizRoutes, { db, mailer });
  await app.register(bizAdminRoutes, { db, mailer });
  return app;
}
