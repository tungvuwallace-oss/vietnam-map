// World Bank — World Development Indicators (CC BY 4.0): chỉ số vĩ mô cấp QUỐC GIA cho trang nhà đầu tư.
// Là số liệu tổng hợp (econ.aggregate_stats, scope = national), không bao giờ thành điểm trên bản đồ.
// Giữ tối đa 6 năm gần nhất có số liệu cho mỗi chỉ số; WB có thể chỉnh số năm cũ → ghi đè khi giá trị đổi.

import { withTx } from '../../db.ts';
import { stableHash } from '../parsers.ts';
import type { SyncAdapter } from '../types.ts';

const SOURCE_ID = 'SRC-WORLDBANK';
const API = 'https://api.worldbank.org/v2/country/VNM/indicator/';

/** Mã WB → đơn vị hiển thị. Mã lưu trong CSDL có tiền tố "WB:" để không trùng chỉ tiêu trong nước. */
export const WB_INDICATORS: Record<string, string> = {
  'NY.GDP.MKTP.CD': 'USD',          // GDP (giá hiện hành)
  'NY.GDP.MKTP.KD.ZG': '%',         // Tăng trưởng GDP
  'NY.GDP.PCAP.CD': 'USD',          // GDP bình quân đầu người
  'BX.KLT.DINV.CD.WD': 'USD',       // FDI ròng vào (BoP)
  'NE.EXP.GNFS.CD': 'USD',          // Xuất khẩu hàng hoá và dịch vụ
  'FP.CPI.TOTL.ZG': '%',            // Lạm phát (CPI)
  'SP.POP.TOTL': 'người',           // Dân số
  'SL.TLF.TOTL.IN': 'người',        // Lực lượng lao động
};

export interface WbPoint { code: string; name: string; year: number; value: number }

/** Đọc phản hồi JSON của API v2 ([meta, rows]); bỏ năm không có giá trị. */
export function parseWorldBank(body: string, code: string): WbPoint[] {
  const j = JSON.parse(body);
  if (!Array.isArray(j) || !Array.isArray(j[1])) {
    const msg = Array.isArray(j) ? j[0]?.message?.[0]?.value : undefined;
    throw new Error(`World Bank ${code}: phản hồi không đúng cấu trúc${msg ? ` — ${msg}` : ''}`);
  }
  return j[1]
    .filter((r: any) => r?.indicator?.id === code && r?.countryiso3code === 'VNM' && r.value !== null && /^\d{4}$/.test(String(r.date)))
    .map((r: any) => ({ code, name: String(r.indicator.value), year: Number(r.date), value: Number(r.value) }))
    .filter((p: WbPoint) => Number.isFinite(p.value))
    .sort((a: WbPoint, b: WbPoint) => b.year - a.year)
    .slice(0, 6);
}

export const worldBankVn: SyncAdapter = {
  id: 'worldbank-vn',
  sourceId: SOURCE_ID,
  title: 'Chỉ số vĩ mô Việt Nam (World Bank WDI, CC BY 4.0)',
  intervalHours: 24 * 7,
  async run(ctx) {
    const points: WbPoint[] = [];
    const empty: string[] = [];
    for (const code of Object.keys(WB_INDICATORS)) {
      const r = await ctx.fetcher.fetch(`${API}${code}?format=json&per_page=20&mrv=10`, { rawName: `${code}.json`, timeoutMs: 60_000 });
      const pts = parseWorldBank(r.text, code);
      if (!pts.length) empty.push(code);
      points.push(...pts);
    }
    const sha = stableHash(points);
    if (sha === ctx.state.content_sha256) return { contentSha256: sha, unchanged: true, recordsSeen: points.length, recordsWritten: 0 };
    const details = { indicators: Object.keys(WB_INDICATORS).length, points: points.length, latest: Object.fromEntries(Object.keys(WB_INDICATORS).map((c) => [c, points.find((p) => p.code === c)?.year ?? null])), empty };
    if (ctx.dryRun) return { contentSha256: sha, recordsSeen: points.length, recordsWritten: 0, details };

    const collectedAt = new Date().toISOString();
    let written = 0;
    await withTx(ctx.db, ctx.actor, 'sync worldbank-vn', async (c) => {
      for (const p of points) {
        const r = await c.query(
          `INSERT INTO econ.aggregate_stats (indicator_code, indicator_name, scope, province_id, value, unit, as_of, period,
             source_id, source_url, collected_at, notes, source_label)
           VALUES ($1,$2,'national',NULL,$3,$4,$5,$6,$7,$8,$9,$10,'Viet Nam')
           ON CONFLICT ON CONSTRAINT aggregate_stats_uniq DO UPDATE SET
             indicator_name = EXCLUDED.indicator_name, value = EXCLUDED.value, unit = EXCLUDED.unit,
             source_url = EXCLUDED.source_url, collected_at = EXCLUDED.collected_at, updated_at = now()
           WHERE econ.aggregate_stats.value IS DISTINCT FROM EXCLUDED.value`,
          [`WB:${p.code}`, p.name, p.value, WB_INDICATORS[p.code], `${p.year}-12-31`, String(p.year), SOURCE_ID,
           `https://data.worldbank.org/indicator/${p.code}?locations=VN`, collectedAt, 'Số liệu năm; as_of = 31/12 của năm số liệu.']);
        written += r.rowCount ?? 0;
      }
      await c.query(`UPDATE econ.sources SET last_accessed_at = now() WHERE source_id = $1`, [SOURCE_ID]);
    });
    return { contentSha256: sha, recordsSeen: points.length, recordsWritten: written, message: `${points.length} giá trị, ${written} mới/thay đổi`, details };
  },
};
