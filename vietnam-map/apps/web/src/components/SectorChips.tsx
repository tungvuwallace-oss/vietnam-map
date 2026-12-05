import { OCOP_SECTOR_LABEL, isOcopSector, type Lang } from '@vnmap/core';
import { useI18n, translate } from '../i18n';

/** Nhãn ngành OCOP (6 nhóm chuẩn) theo ngôn ngữ giao diện. Mã không hợp lệ/không có → "chưa phân loại". */
export function useSectorLabel(forced?: Lang) {
  const { lang: g } = useI18n();
  const lang = forced ?? g;
  return (code: string | null | undefined) => (isOcopSector(code) ? OCOP_SECTOR_LABEL[lang][code] : translate(lang, 'sector.unclassified'));
}

export function SectorChips({ codes, lang }: { codes: Array<string | null>; lang?: Lang }) {
  const label = useSectorLabel(lang);
  const list = [...new Set(codes.filter(isOcopSector))];
  if (!list.length) return null;
  return <span className="sector-chips">{list.map((c) => <span key={c} className={`sector-chip sc-${c}`}>{label(c)}</span>)}</span>;
}
