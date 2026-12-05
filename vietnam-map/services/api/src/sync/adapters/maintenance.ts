// Việc định kỳ không cần mạng: chứng nhận OCOP hết hạn → hàng đợi duyệt; xoá yêu cầu nhà đầu tư quá hạn lưu trữ.

import { queueExpiredCertificates } from '../../econ/importer.ts';
import { stableHash } from '../parsers.ts';
import type { SyncAdapter } from '../types.ts';

export const maintenance: SyncAdapter = {
  id: 'maintenance',
  sourceId: '',
  title: 'Bảo trì hằng ngày: chứng nhận hết hạn, xoá dữ liệu cá nhân quá hạn',
  intervalHours: 24,
  async run(ctx) {
    if (ctx.dryRun) return { contentSha256: stableHash(ctx.today.toISOString().slice(0, 10)), recordsSeen: 0, recordsWritten: 0 };
    const expired = await queueExpiredCertificates(ctx.db);
    const purged = (await ctx.db.query('SELECT econ.purge_expired_inquiries() AS n')).rows[0].n as number;
    return {
      contentSha256: stableHash({ day: ctx.today.toISOString().slice(0, 10), expired, purged }),
      recordsSeen: expired + purged, recordsWritten: expired + purged,
      message: `${expired} chứng nhận hết hạn vào hàng đợi; ${purged} yêu cầu nhà đầu tư đã xoá`,
    };
  },
};
