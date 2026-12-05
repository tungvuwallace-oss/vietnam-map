import { config, assertAdminToken } from './config.ts';
import { createPool } from './db.ts';
import { buildApp } from './app.ts';

assertAdminToken();
const db = createPool(config.databaseUrl);
const app = await buildApp(db, { logger: true });
await app.listen({ port: config.port, host: config.host });

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, async () => {
    await app.close();
    await db.end();
    process.exit(0);
  });
}
