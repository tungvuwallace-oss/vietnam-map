import { OCOP_SECTOR_LABEL, isOcopSector } from '@vnmap/core';
import { useI18n } from '../i18n';

/** Nhãn ngành OCOP (6 nhóm chuẩn) theo ngôn ngữ giao diện. Mã không hợp lệ/không có → "chưa phân loại". */
export function useSectorLabel() {
  const { t, lang } = useI18n();
  return (code: string | null | undefined) => (isOcopSector(code) ? OCOP_SECTOR_LABEL[lang][code] : t('sector.unclassified'));
}

export function SectorChips({ codes }: { codes: Array<string | null> }) {
  const label = useSectorLabel();
  const list = [...new Set(codes.filter(isOcopSector))];
  if (!list.length) return null;
  return <span className="sector-chips">{list.map((c) => <span key={c} className={`sector-chip sc-${c}`}>{label(c)}</span>)}</span>;
}
