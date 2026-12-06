// Bộ chạy đồng bộ: ghi econ.sync_runs, cập nhật econ.sync_state, phân loại rào cản truy cập.
// Chạy theo lịch:  npm run econ -- sync all --due   (worker gọi mỗi giờ; chỉ chạy adapter đã đến hạn)

import path from 'node:path';
import type { Db } from '../db.ts';
import { PoliteFetcher, AccessBarrier } from './fetcher.ts';
import { ensureSyncSources } from './sources.ts';
import type { SyncAdapter, SyncState } from './types.ts';
import { mtqgOcop } from './adapters/mtqg.ts';
import { investVietnamZones } from './adapters/investvietnam.ts';
import { wikidataLabels } from './adapters/wikidata.ts';
import { worldBankVn } from './adapters/worldbank.ts';
import { nsoProvinces } from './adapters/nso.ts';
import { osmIndustrial } from './adapters/osm.ts';
import { maintenance } from './adapters/maintenance.ts';
import { ocopThanhHoa, ocopSonLa, ocopDecisionAdapters } from './adapters/ocop-provinces.ts';

/** Thứ tự có ý nghĩa: KCN trước, rồi nhãn Wikidata (cần KCN đã có để khớp). */
export const ADAPTERS: SyncAdapter[] = [maintenance, mtqgOcop, ocopThanhHoa, ocopSonLa, ...ocopDecisionAdapters, investVietnamZones, wikidataLabels, worldBankVn, nsoProvinces, osmIndustrial];

export function findSyncAdapter(id: string): SyncAdapter | undefined {
  return ADAPTERS.find((a) => a.id === id);
}

export interface RunOptions {
  trigger?: 'manual' | 'schedule' | 'api';
  dryRun?: boolean;
  due?: boolean;
  /** Bỏ qua so sánh băm nội dung (vd sau khi nguồn vừa được cho phép công khai). */
  force?: boolean;
  actor?: string;
  rawDir?: string;
  now?: Date;
  /** Cho test: thay fetch, bỏ giãn cách. */
  fetchImpl?: typeof fetch;
  minIntervalMs?: number;
  log?: (msg: string) => void;
}

export interface RunReport {
  adapter: string;
  runId?: number;
  status: 'ok' | 'unchanged' | 'staged_only' | 'blocked' | 'failed' | 'skipped_not_due' | 'disabled' | 'dry_run';
  message?: string;
}

async function loadState(db: Db, a: SyncAdapter): Promise<SyncState> {
  await db.query(`INSERT INTO econ.sync_state (adapter, source_id) VALUES ($1, $2) ON CONFLICT (adapter) DO NOTHING`, [a.id, a.sourceId || null]);
  return (await db.query('SELECT * FROM econ.sync_state WHERE adapter = $1', [a.id])).rows[0];
}

export function isDue(state: Pick<SyncState, 'last_success_at' | 'consecutive_failures'>, intervalHours: number, now: Date): boolean {
  if (!state.last_success_at) return true;
  const hours = (now.getTime() - new Date(state.last_success_at).getTime()) / 3_600_000;
  return hours >= intervalHours;
}

/** Thất bại liên tiếp → giãn dần 1, 2, 4 … tối đa 24 giờ, để không gõ cửa máy chủ đang lỗi. */
export function backoffHours(failures: number): number {
  return failures <= 0 ? 0 : Math.min(24, 2 ** (failures - 1));
}

export async function runSync(db: Db, ids: string[] | 'all', o: RunOptions = {}): Promise<RunReport[]> {
  const now = o.now ?? new Date();
  const log = o.log ?? ((m: string) => console.log(m));
  const list = ids === 'all' ? ADAPTERS : ids.map((id) => {
    const a = findSyncAdapter(id);
    if (!a) throw new Error(`Không có adapter "${id}". Có: ${ADAPTERS.map((x) => x.id).join(', ')}`);
    return a;
  });
  await ensureSyncSources(db);
  const reports: RunReport[] = [];
  for (const a of list) {
    const state = await loadState(db, a);
    if (o.force) state.content_sha256 = null;
    if (!state.enabled) { reports.push({ adapter: a.id, status: 'disabled' }); continue; }
    if (o.due) {
      const lastAttempt = (await db.query('SELECT last_attempt_at FROM econ.sync_state WHERE adapter = $1', [a.id])).rows[0]?.last_attempt_at as Date | null;
      const waitFail = lastAttempt && state.consecutive_failures > 0
        && (now.getTime() - new Date(lastAttempt).getTime()) / 3_600_000 < backoffHours(state.consecutive_failures);
      if (waitFail || !isDue(state, a.intervalHours, now)) { reports.push({ adapter: a.id, status: 'skipped_not_due' }); continue; }
    }
    const run = (await db.query(`INSERT INTO econ.sync_runs (adapter, trigger) VALUES ($1, $2) RETURNING id`, [a.id, o.trigger ?? 'manual'])).rows[0];
    const runId = Number(run.id);
    const fetcher = new PoliteFetcher({ adapter: a.id, rawDir: o.dryRun ? undefined : o.rawDir, fetchImpl: o.fetchImpl, minIntervalMs: o.minIntervalMs });
    log(`▶ ${a.id}: ${a.title}`);
    let report: RunReport;
    try {
      const out = await a.run({ db, fetcher, state, actor: o.actor ?? `sync:${a.id}`, dryRun: !!o.dryRun, today: now, log });
      const status: RunReport['status'] = o.dryRun ? 'dry_run' : out.unchanged ? 'unchanged' : out.stagedOnly ? 'staged_only' : 'ok';
      await db.query(
        `UPDATE econ.sync_runs SET finished_at = now(), status = $2, http_requests = $3, content_sha256 = $4, records_seen = $5,
           records_written = $6, batch_ids = $7, raw_paths = $8, message = $9, details = $10 WHERE id = $1`,
        [runId, status === 'dry_run' ? 'ok' : status, fetcher.requests, out.contentSha256, out.recordsSeen, out.recordsWritten,
         out.batchIds ?? [], fetcher.rawPaths.map((p) => path.relative(process.cwd(), p)), out.message ?? null, JSON.stringify({ ...out.details, dry_run: !!o.dryRun })]);
      if (!o.dryRun) {
        await db.query(
          `UPDATE econ.sync_state SET last_attempt_at = now(), last_success_at = now(), last_status = $2, consecutive_failures = 0,
             content_sha256 = $3 WHERE adapter = $1`, [a.id, status, out.contentSha256]);
      }
      report = { adapter: a.id, runId, status, message: out.message };
    } catch (e: any) {
      const blocked = e instanceof AccessBarrier;
      const status = blocked ? 'blocked' : 'failed';
      const message = blocked ? `[${e.kind}${e.httpStatus ? ` ${e.httpStatus}` : ''}] ${e.message} — ${shortUrl(e.url)}` : (e?.message ?? String(e));
      await db.query(
        `UPDATE econ.sync_runs SET finished_at = now(), status = $2, http_requests = $3, raw_paths = $4, message = $5,
           details = $6 WHERE id = $1`,
        [runId, status, fetcher.requests, fetcher.rawPaths.map((p) => path.relative(process.cwd(), p)), message,
         JSON.stringify(blocked ? { barrier: e.kind, url: e.url, http_status: e.httpStatus ?? null } : { stack: String(e?.stack ?? '').split('\n').slice(0, 5) })]);
      if (!o.dryRun) {
        await db.query(`UPDATE econ.sync_state SET last_attempt_at = now(), last_status = $2, consecutive_failures = consecutive_failures + 1 WHERE adapter = $1`, [a.id, status]);
      }
      report = { adapter: a.id, runId, status, message };
    }
    log(`  ${report.status === 'ok' || report.status === 'unchanged' || report.status === 'dry_run' ? '✓' : report.status === 'staged_only' ? '◐' : '✗'} ${report.status}${report.message ? `: ${report.message}` : ''}`);
    reports.push(report);
  }
  return reports;
}

function shortUrl(u: string): string {
  try { const x = new URL(u); return `${x.origin}${x.pathname}${x.search ? '?…' : ''}`; } catch { return u.slice(0, 120); }
}

export async function syncStatus(db: Db) {
  const adapters = (await db.query(
    `SELECT s.adapter, s.source_id, s.enabled, s.last_attempt_at, s.last_success_at, s.last_status, s.consecutive_failures,
            src.license_status, src.redistribution_allowed, src.permission_note,
            (SELECT row_to_json(r) FROM (SELECT id, started_at, finished_at, status, records_seen, records_written, message
               FROM econ.sync_runs WHERE adapter = s.adapter ORDER BY started_at DESC LIMIT 1) r) AS last_run
     FROM econ.sync_state s LEFT JOIN econ.sources src ON src.source_id = s.source_id ORDER BY s.adapter`)).rows;
  const known = new Map(adapters.map((r: any) => [r.adapter, r]));
  return ADAPTERS.map((a) => ({ adapter: a.id, title: a.title, interval_hours: a.intervalHours, ...(known.get(a.id) ?? { last_status: null }) }));
}
