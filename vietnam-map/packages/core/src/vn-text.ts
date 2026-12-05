// Xử lý chữ tiếng Việt cho tìm kiếm: bỏ dấu, chuẩn hoá viết tắt, tách địa chỉ.

/** Bỏ dấu tiếng Việt, gồm cả đ/Đ. "Hà Nội" → "Ha Noi". */
export function removeDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFC');
}

// Viết tắt thường gặp trong địa chỉ và cách gõ tìm kiếm (đã bỏ dấu, chữ thường).
const PHRASE_ALIASES: Array<[RegExp, string]> = [
  [/\btp\.?\s*hcm\b/g, 'ho chi minh'],
  [/\bhcm\b/g, 'ho chi minh'],
  [/\bsai gon\b/g, 'ho chi minh'],
  [/\bsg\b/g, 'ho chi minh'],
  [/\bhn\b/g, 'ha noi'],
  [/\bdn\b/g, 'da nang'],
];

const TOKEN_ALIASES: Record<string, string> = {
  tp: 'thanh pho',
  tx: 'thi xa',
  tt: 'thi tran',
  q: 'quan',
  p: 'phuong',
  h: 'huyen',
  x: 'xa',
  kcn: 'khu cong nghiep',
  ccn: 'cum cong nghiep',
  htx: 'hop tac xa',
  bv: 'benh vien',
  dh: 'dai hoc',
};

/**
 * Chuẩn hoá câu tìm kiếm về dạng không dấu, chữ thường, mở rộng viết tắt.
 * "Q.1, TP.HCM" → "quan 1 ho chi minh"; "p12 q go vap" → "phuong 12 quan go vap".
 */
export function normalizeQuery(input: string): string {
  let s = removeDiacritics(input).toLowerCase();
  for (const [re, rep] of PHRASE_ALIASES) s = s.replace(re, rep);
  s = s.replace(/[,;()]/g, ' ');

  const out: string[] = [];
  for (const raw of s.split(/\s+/)) {
    if (!raw) continue;
    // "q.1", "q1", "p.12", "p12"
    const m = raw.match(/^(q|p|tp|tx|h|x)\.?(\d+)$/);
    if (m) {
      out.push(TOKEN_ALIASES[m[1]!]!, m[2]!);
      continue;
    }
    const bare = raw.replace(/\.+$/, '');
    // "tp.thu" → "tp" + "thu"
    const dotted = raw.match(/^(tp|tx|tt|q|p|h)\.(.+)$/);
    if (dotted) {
      out.push(TOKEN_ALIASES[dotted[1]!]!, dotted[2]!);
      continue;
    }
    out.push(TOKEN_ALIASES[bare] ?? bare);
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

export interface ParsedAddress {
  housenumber?: string;
  alley?: string; // ngõ/ngách/hẻm/kiệt, giữ nguyên chữ có dấu
  street?: string;
  ward?: string;
  district?: string;
  province?: string;
  rest: string[];
}

const ALLEY_RE = /^((?:ngõ|ngách|hẻm|kiệt|hẻm số|ngõ số)\s+[\w/]+)\s*/i;
const HOUSE_RE = /^(?:số\s+)?(\d+[A-Za-z]?(?:\/\d+[A-Za-z]?)*)\s+/i;

/**
 * Tách địa chỉ kiểu Việt Nam theo dấu phẩy.
 * "Số 12 ngõ 34 Hoàng Hoa Thám, Phường Ngọc Hà, Hà Nội"
 *   → { housenumber: "12", alley: "ngõ 34", street: "Hoàng Hoa Thám", ward: "Phường Ngọc Hà", province: "Hà Nội" }
 */
export function parseAddress(input: string): ParsedAddress {
  const parts = input.split(',').map((p) => p.trim()).filter(Boolean);
  const result: ParsedAddress = { rest: [] };
  if (parts.length === 0) return result;

  let first = parts.shift()!;
  const house = first.match(HOUSE_RE);
  if (house) {
    result.housenumber = house[1];
    first = first.slice(house[0].length);
  }
  const alley = first.match(ALLEY_RE);
  if (alley) {
    result.alley = alley[1]!.trim();
    first = first.slice(alley[0].length);
  }
  if (first.trim()) result.street = first.trim();

  for (const part of parts) {
    const a = removeDiacritics(part).toLowerCase();
    if (/^(phuong|xa|thi tran|p\.?\s?\d|p\.)/.test(a) && !result.ward) result.ward = part;
    else if (/^(quan|huyen|thi xa|q\.?\s?\d|q\.)/.test(a) && !result.district) result.district = part;
    else if (/^(tinh|thanh pho|tp\.?)/.test(a) || isKnownProvince(a)) result.province = part;
    else result.rest.push(part);
  }
  // Phần cuối không nhận diện được thường là tỉnh/thành
  if (!result.province && result.rest.length > 0) result.province = result.rest.pop();
  return result;
}

const MAJOR_CITIES = ['ha noi', 'ho chi minh', 'da nang', 'hai phong', 'can tho', 'hue'];
function isKnownProvince(asciiLower: string): boolean {
  const s = asciiLower.replace(/^(tp\.?\s*|thanh pho\s+|tinh\s+)/, '');
  return MAJOR_CITIES.includes(s);
}
