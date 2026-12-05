// Bốn phiên bản thị trường để kết nối nhà đầu tư nước ngoài với địa phương Việt Nam.
// Dùng chung cho API và web. Chỉ chứa cấu hình giao diện + liên kết tới trang chính thức đã kiểm tra tồn tại;
// không chứa số liệu thị trường (số liệu phải đến từ nguồn có ghi nguồn).

export const LANGS = ['vi', 'en', 'zh', 'ja', 'ko'] as const;
export type Lang = (typeof LANGS)[number];

export const EDITION_IDS = ['vn-us', 'cn', 'jp', 'kr'] as const;
export type EditionId = (typeof EDITION_IDS)[number];

export interface Edition {
  id: EditionId;
  /** Ngôn ngữ giao diện, cái đầu là mặc định. Luôn có vi và en làm phương án dự phòng. */
  langs: Lang[];
  defaultLang: Lang;
  /** Thẻ BCP 47 cho định dạng số/ngày. */
  locale: string;
  /** Quốc gia gợi ý sẵn trong form liên hệ (người dùng vẫn chọn được mọi quốc gia). */
  suggestedCountry: string;
  /**
   * Trang chính thức theo ngôn ngữ — chỉ đưa vào trang đã kiểm tra trả về 200 (05/12/2026).
   * investvietnam.gov.vn/ja/, /ko/, /zh/ trả về 404 nên phiên bản JP/KR/CN tạm dẫn bản tiếng Anh.
   */
  officialGuides: Array<{ label: string; url: string; lang: Lang }>;
}

export const EDITIONS: Record<EditionId, Edition> = {
  'vn-us': {
    id: 'vn-us', langs: ['en', 'vi'], defaultLang: 'en', locale: 'en-US', suggestedCountry: 'US',
    officialGuides: [
      { label: 'Vietnam National Investment Portal — Industrial zones (English)', url: 'https://investvietnam.gov.vn/en/kcn.pl.html', lang: 'en' },
      { label: 'Cổng Thông tin quốc gia về đầu tư — Khu công nghiệp', url: 'https://investvietnam.gov.vn/vi/khu-cong-nghiep.pl.html', lang: 'vi' },
    ],
  },
  cn: {
    id: 'cn', langs: ['zh', 'en', 'vi'], defaultLang: 'zh', locale: 'zh-CN', suggestedCountry: 'CN',
    // investvietnam.gov.vn chưa có dữ liệu tiếng Trung (kiểm tra 05/12/2026) → dẫn bản tiếng Anh.
    officialGuides: [{ label: 'Vietnam National Investment Portal — Industrial zones (English)', url: 'https://investvietnam.gov.vn/en/kcn.pl.html', lang: 'en' }],
  },
  jp: {
    id: 'jp', langs: ['ja', 'en', 'vi'], defaultLang: 'ja', locale: 'ja-JP', suggestedCountry: 'JP',
    officialGuides: [{ label: 'Vietnam National Investment Portal — Industrial zones (English)', url: 'https://investvietnam.gov.vn/en/kcn.pl.html', lang: 'en' }],
  },
  kr: {
    id: 'kr', langs: ['ko', 'en', 'vi'], defaultLang: 'ko', locale: 'ko-KR', suggestedCountry: 'KR',
    officialGuides: [{ label: 'Vietnam National Investment Portal — Industrial zones (English)', url: 'https://investvietnam.gov.vn/en/kcn.pl.html', lang: 'en' }],
  },
};

export function isLang(x: unknown): x is Lang {
  return typeof x === 'string' && (LANGS as readonly string[]).includes(x);
}
export function isEdition(x: unknown): x is EditionId {
  return typeof x === 'string' && (EDITION_IDS as readonly string[]).includes(x);
}

/** Chọn tên theo thứ tự ưu tiên; luôn rơi về tên gốc tiếng Việt. */
export function pickName(names: Partial<Record<Lang, string>>, fallback: Lang[], original: string): { name: string; lang: Lang } {
  for (const l of fallback) if (names[l]) return { name: names[l]!, lang: l };
  return { name: original, lang: 'vi' };
}

// ───────────── Yêu cầu kết nối của nhà đầu tư ─────────────

/** Phiên bản nội dung đồng ý; đổi khi văn bản đồng ý thay đổi (lưu kèm mỗi yêu cầu). */
export const INQUIRY_CONSENT_VERSION = '2026-12-05';

export interface InquiryInput {
  edition: string; lang: string; target_type: string; target_id: string;
  organization?: string; investor_country?: string; sector?: string; land_need_ha?: number | string | null;
  timeline?: string; message: string; contact_name?: string; contact_email: string;
  consent: boolean; consent_version: string;
  /** Bẫy bot: phải để trống. */
  website?: string;
}

export interface InquiryValue {
  edition: EditionId; lang: Lang; target_type: 'province' | 'industrial_asset'; target_id: string;
  organization: string | null; investor_country: string | null; sector: string | null; land_need_ha: number | null;
  timeline: string | null; message: string; contact_name: string | null; contact_email: string; consent_version: string;
}

const clean = (s: unknown, max: number): string | null => {
  if (typeof s !== 'string') return null;
  const t = s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
  return t ? t.slice(0, max) : null;
};

export function validateInquiry(x: Partial<InquiryInput>): { ok: true; value: InquiryValue } | { ok: false; errors: Record<string, string>; spam?: boolean } {
  const errors: Record<string, string> = {};
  if (x.website) return { ok: false, errors: { _: 'rejected' }, spam: true };
  if (!isEdition(x.edition)) errors.edition = 'invalid';
  if (!isLang(x.lang)) errors.lang = 'invalid';
  if (x.target_type !== 'province' && x.target_type !== 'industrial_asset') errors.target_type = 'invalid';
  const target = clean(x.target_id, 64);
  if (!target) errors.target_id = 'required';
  const message = clean(x.message, 4000);
  if (!message || message.length < 10) errors.message = 'too_short';
  const email = clean(x.contact_email, 254);
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errors.contact_email = 'invalid';
  const country = clean(x.investor_country, 8)?.toUpperCase() ?? null;
  if (country && !/^[A-Z]{2}$/.test(country)) errors.investor_country = 'invalid';
  let land: number | null = null;
  if (x.land_need_ha !== undefined && x.land_need_ha !== null && x.land_need_ha !== '') {
    land = Number(x.land_need_ha);
    if (!Number.isFinite(land) || land < 0 || land > 100000) errors.land_need_ha = 'invalid';
  }
  if (x.consent !== true) errors.consent = 'required';
  if (x.consent_version !== INQUIRY_CONSENT_VERSION) errors.consent_version = 'outdated';
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      edition: x.edition as EditionId, lang: x.lang as Lang, target_type: x.target_type as InquiryValue['target_type'], target_id: target!,
      organization: clean(x.organization, 200), investor_country: country, sector: clean(x.sector, 120), land_need_ha: land,
      timeline: clean(x.timeline, 120), message: message!, contact_name: clean(x.contact_name, 120), contact_email: email!.toLowerCase(),
      consent_version: x.consent_version!,
    },
  };
}
