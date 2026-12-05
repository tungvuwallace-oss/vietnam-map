import pg from 'pg';

// numeric → number (diện tích, tỷ lệ lấp đầy); date → chuỗi YYYY-MM-DD để không lệch múi giờ.
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));
pg.types.setTypeParser(1082, (v) => v);

export type Db = pg.Pool;

export function createPool(connectionString: string): Db {
  return new pg.Pool({ connectionString, max: 10 });
}

/**
 * Chạy trong transaction, gắn người thực hiện + lý do cho trigger audit của schema econ.
 */
export async function withTx<T>(db: Db, actor: string, reason: string | null, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    await c.query(`SELECT set_config('econ.actor', $1, true), set_config('econ.reason', $2, true)`, [actor, reason ?? '']);
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
