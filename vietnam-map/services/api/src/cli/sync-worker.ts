// Worker đồng bộ tự động: mỗi SYNC_TICK_MINUTES (mặc định 60) chạy các adapter đã đến hạn.
// Dùng khoá advisory của PostgreSQL nên chạy nhiều bản worker cũng không chạy trùng.
//   npm run sync:worker -w @vnmap/api        (hoặc dịch vụ sync-worker trong docker-compose)

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.ts';
import { createPool } from '../db.ts';
import { runSync } from '../sync/runner.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const TICK_MS = Math.max(5, Number(process.env.SYNC_TICK_MINUTES ?? 60)) * 60_000;
const LOCK_KEY = 0x766e6d6170; // "vnmap"

const db = createPool(config.databaseUrl);
let stopping = false;

async function tick() {
  const c = await db.connect();
  try {
    const got = (await c.query('SELECT pg_try_advisory_lock($1) AS ok', [LOCK_KEY])).rows[0].ok;
    if (!got) { console.log(`[${new Date().toISOString()}] worker khác đang chạy, bỏ qua lượt này`); return; }
    try {
      console.log(`[${new Date().toISOString()}] lượt đồng bộ`);
      await runSync(db, 'all', { due: true, trigger: 'schedule', rawDir: path.join(ROOT, 'data/raw/sync') });
    } finally {
      await c.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]);
    }
  } catch (e) {
    console.error('Lỗi lượt đồng bộ:', e);
  } finally {
    c.release();
  }
}

async function loop() {
  while (!stopping) {
    await tick();
    for (let waited = 0; waited < TICK_MS && !stopping; waited += 1000) await new Promise((r) => setTimeout(r, 1000));
  }
  await db.end();
}

for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { stopping = true; });
await loop();
