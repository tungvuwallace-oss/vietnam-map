import { EDITION_IDS, type EditionId, type Lang } from '@vnmap/core';
import { useI18n, setLang, setEdition, LANG_NAME, translate } from '../i18n';

/** Chọn ngôn ngữ (trong phiên bản) và — nếu bản build không cố định — chọn phiên bản thị trường. */
export function LangBar() {
  const { t, edition, lang } = useI18n();
  const fixed = Boolean(import.meta.env.VITE_EDITION);
  return (
    <div className="langbar">
      {!fixed && (
        <select aria-label={t('edition.label')} value={edition.id} onChange={(e) => setEdition(e.target.value as EditionId)}>
          {EDITION_IDS.map((id) => <option key={id} value={id}>{t(`edition.${id}`)}</option>)}
        </select>
      )}
      <select aria-label={t('lang.label')} value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
        {edition.langs.map((l) => <option key={l} value={l}>{LANG_NAME[l]}</option>)}
      </select>
    </div>
  );
}

/** `lang` ghi đè ngôn ngữ chung (vd cổng doanh nghiệp có bộ chọn Việt/Anh riêng). */
export function TopNav({ current, lang: forced }: { current: 'map' | 'invest' | 'biz'; lang?: Lang }) {
  const { t: tg } = useI18n();
  const t = (k: string) => (forced ? translate(forced, k) : tg(k));
  return (
    <nav className="topnav">
      <a href="#5/16/106" className={current === 'map' ? 'active' : ''}>{t('nav.map')}</a>
      <a href="#/invest" className={current === 'invest' ? 'active' : ''}>{t('nav.invest')}</a>
      <a href="#/biz" className={current === 'biz' ? 'active' : ''}>{t('nav.biz')}</a>
    </nav>
  );
}
