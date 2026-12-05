// Hiển thị phần TỰ KHAI của doanh nghiệp cho nhà đầu tư — luôn có nhãn "doanh nghiệp tự cung cấp",
// tách khỏi thông tin chính thức. Văn bản lấy theo ngôn ngữ người xem, lùi về ngôn ngữ khác (ghi rõ đang hiển thị ngôn ngữ nào).

import { pickText, type I18nText, type Lang } from '@vnmap/core';
import { useI18n, LANG_NAME } from '../i18n';

function useText() {
  const { lang, edition } = useI18n();
  return (x: I18nText | null | undefined) => pickText(x, [lang, ...edition.langs, 'en', 'vi'] as Lang[]);
}

function Text({ value }: { value: I18nText | null | undefined }) {
  const { t, lang } = useI18n();
  const pick = useText()(value);
  if (!pick) return null;
  return (
    <div className="self-text" lang={pick.lang === 'zh' ? 'zh-CN' : pick.lang}>
      {pick.text}
      {pick.lang !== lang && <span className="muted tiny"> ({t('bizpub.writtenIn', { lang: LANG_NAME[pick.lang] })})</span>}
    </div>
  );
}

export function BizProfileBlock({ profile }: { profile: any }) {
  const { t, date, country } = useI18n();
  if (!profile) return null;
  const rows: Array<[string, React.ReactNode]> = [];
  if (profile.seeking?.length) rows.push([t('bizpub.seeking'), <span className="sector-chips">{profile.seeking.map((s: string) => <span key={s} className="sector-chip seek">{t(`bizpub.seek.${s}`)}</span>)}</span>]);
  if (profile.founded_year) rows.push([t('bizpub.founded'), profile.founded_year]);
  if (profile.employees_range) rows.push([t('bizpub.employees'), profile.employees_range]);
  if (profile.annual_capacity) rows.push([t('bizpub.capacity'), profile.annual_capacity]);
  if (profile.export_markets?.length) rows.push([t('bizpub.exportMarkets'), profile.export_markets.map((c: string) => country(c)).join(', ')]);
  if (profile.certifications?.length) rows.push([t('bizpub.certs'), profile.certifications.join(', ')]);
  if (profile.website) rows.push([t('bizpub.website'), <a href={profile.website} target="_blank" rel="noreferrer nofollow ugc">{profile.website}</a>]);
  if (profile.public_email) rows.push([t('bizpub.email'), <a href={`mailto:${profile.public_email}`}>{profile.public_email}</a>]);
  if (profile.public_phone) rows.push([t('bizpub.phone'), <a href={`tel:${profile.public_phone}`}>{profile.public_phone}</a>]);
  return (
    <div className="self-declared">
      <div className="self-badge" title={t('bizpub.selfDeclaredNote')}>{t('bizpub.selfDeclared')} · <span className="muted tiny">{t('bizpub.updated', { d: date(profile.updated_at) })}</span></div>
      {profile.description && Object.keys(profile.description).length > 0 && <><h4>{t('bizpub.about')}</h4><Text value={profile.description} /></>}
      {profile.cooperation_note && Object.keys(profile.cooperation_note).length > 0 && <><h4>{t('bizpub.cooperation')}</h4><Text value={profile.cooperation_note} /></>}
      {rows.length > 0 && <dl>{rows.map(([k, v]) => <div key={k} className="dlrow"><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {profile.location && <div className="muted tiny">{t('bizpub.locSelf')}</div>}
      <div className="muted tiny">{t('bizpub.selfDeclaredNote')}</div>
    </div>
  );
}

export function BizProductBlock({ profile }: { profile: any }) {
  const { t } = useI18n();
  if (!profile) return null;
  const extra = [
    profile.specifications && `${t('bizpub.specs')}: ${profile.specifications}`,
    profile.annual_output && `${t('bizpub.output')}: ${profile.annual_output}`,
    profile.min_order && `${t('bizpub.minOrder')}: ${profile.min_order}`,
  ].filter(Boolean);
  return (
    <div className="self-declared small-line">
      <span className="self-badge tiny">{t('bizpub.selfDeclared')}</span>
      <Text value={profile.description} />
      {extra.length > 0 && <div className="muted small-line">{extra.join(' · ')}</div>}
    </div>
  );
}

/** Mô tả ngắn theo ngôn ngữ người xem (dùng trong bảng sản phẩm của hồ sơ tỉnh). */
export function SelfText({ value }: { value: I18nText | null | undefined }) {
  return <Text value={value} />;
}
