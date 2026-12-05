// Đọc/ghi CSV theo RFC 4180 (dấu phẩy, ngoặc kép, xuống dòng trong ô), bỏ BOM UTF-8.
// Đủ dùng cho template của gói dữ liệu; không cần thêm thư viện.

export function parseCsv(text: string): { headers: string[]; rows: Array<Record<string, string>> } {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const records: string[][] = [];
  let field = '';
  let record: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += c;
      continue;
    }
    if (c === '"' && field === '') inQuotes = true;
    else if (c === ',') { record.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      record.push(field); field = '';
      records.push(record); record = [];
    } else field += c;
  }
  if (inQuotes) throw new Error('CSV lỗi: thiếu dấu ngoặc kép đóng');
  if (field !== '' || record.length > 0) { record.push(field); records.push(record); }

  const nonEmpty = records.filter((r) => !(r.length === 1 && r[0] === ''));
  const headers = (nonEmpty.shift() ?? []).map((h) => h.trim());
  const rows = nonEmpty.map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ''])));
  return { headers, rows };
}

function cell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Ghi CSV có BOM để Excel mở đúng tiếng Việt. */
export function toCsv(headers: string[], rows: Array<Record<string, unknown>>): string {
  const lines = [headers.map(cell).join(',')];
  for (const r of rows) lines.push(headers.map((h) => cell(r[h])).join(','));
  return '﻿' + lines.join('\r\n') + '\r\n';
}
