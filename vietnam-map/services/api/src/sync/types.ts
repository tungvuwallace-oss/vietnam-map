import type { Db } from '../db.ts';
import type { PoliteFetcher } from './fetcher.ts';

export interface SyncState {
  adapter: string;
  content_sha256: string | null;
  etag: Record<string, { etag?: string; last_modified?: string }>;
  last_success_at: Date | null;
  consecutive_failures: number;
  enabled: boolean;
}

export interface SyncContext {
  db: Db;
  fetcher: PoliteFetcher;
  state: SyncState;
  actor: string;
  dryRun: boolean;
  today: Date;
  log: (msg: string) => void;
}

export interface SyncOutcome {
  /** Băm nội dung đã chuẩn hoá — trùng lần trước thì runner ghi "unchanged". */
  contentSha256: string;
  unchanged?: boolean;
  recordsSeen: number;
  recordsWritten: number;
  batchIds?: number[];
  /** Nguồn chưa cho phép công khai: dữ liệu chỉ nằm ở staging. */
  stagedOnly?: boolean;
  message?: string;
  details?: Record<string, unknown>;
  etag?: SyncState['etag'];
}

export interface SyncAdapter {
  id: string;
  sourceId: string;
  title: string;
  /** Chu kỳ tối thiểu giữa hai lần chạy thành công khi chạy theo lịch (--due). */
  intervalHours: number;
  run(ctx: SyncContext): Promise<SyncOutcome>;
}
