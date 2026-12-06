import { useEffect, useMemo, useState } from 'react';
import { investApi, type InvestProvince, type Attribution, type OcopProductRow, type NationalMacro, type LegacyStat } from '../econApi';
import { OCOP_SECTORS } from '@vnmap/core';
import { useSectorLabel } from './SectorChips';
import { useI18n } from '../i18n';
import { LangBar, TopNav } from './LangBar';
import { InquiryDialog, type InquiryTarget } from './InquiryDialog';
import { VerificationBadge } from './Provenance';
import { SelfText } from './BizProfile';

const HEAD = [['OCOP-06', 'invest.ocopEntities'], ['OCOP-04', 'invest.ocopValid'], ['OCOP-03', 'invest.ocop5']] as const;

function Sources({ list }: { list: Attribution[] }) {
  const { t, date } = useI18n();
  if (!list.length) return null;
  return (
    <div className="muted tiny sources">
      {t('common.source')}: {list.map((s) => (
        <span key={s.source_id}><a href={s.source_url} target="_blank" rel="noreferrer">{s.attribution || s.source_name}</a>{s.last_accessed_at && ` (${date(s.last_accessed_at)})`} </span>
      ))}
    </div>
  );
}

/** Trang nhà đầu tư: #/invest (34 tỉnh) và #/invest/<province_id> (hồ sơ tỉnh). */
export function InvestPage() {
  const { t, edition, lang } = useI18n();
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => { const h = () => setHash(window.location.hash); window.addEventListener('hashchange', h); return () => window.removeEventListener('hashchange', h); }, []);
  const id = decodeURIComponent(hash.replace(/^#\/invest\/?/, ''));
  return (
    <div className="page invest">
      <header className="page-head">
        <div className="brand">{t('brand')}</div>
        <TopNav current="invest" />
        <LangBar />
      </header>
      {id ? <ProvinceProfile id={id} key={`${id}-${edition.id}-${lang}`} /> : <ProvinceList key={`${edition.id}-${lang}`} />}
    </div>
  );
}

/** Chỉ số vĩ mô cấp quốc gia (World Bank). Số tổng hợp — không gắn với địa điểm nào trên bản đồ. */
function NationalBlock({ list }: { list: NationalMacro[] }) {
  const { t, indicator, num, compact } = useI18n();
  if (!list.length) return null;
  const fmt = (v: number, unit: string | null) =>
    unit === '%' ? `${num(Math.round(v * 10) / 10)}%` : unit === 'USD' ? `US$ ${compact(v)}` : compact(v);
  return (
    <section className="national-macro">
      <h2>{t('invest.national')}</h2>
      <div className="macro-grid">
        {list.map((m) => {
          const prev = m.series[1];
          return (
            <a key={m.indicator_code} className="macro-tile" href={m.source_url} target="_blank" rel="noreferrer" title={m.indicator_name}>
              <div className="macro-label">{indicator(m.indicator_code, m.indicator_name)}</div>
              <div className="macro-value">{fmt(m.value, m.unit)} <span className="muted tiny">({m.period})</span></div>
              {prev && <div className="muted tiny">{t('invest.prevYear')} ({prev.period}): {fmt(prev.value, m.unit)}</div>}
            </a>
          );
        })}
      </div>
      <p className="muted tiny">{t('invest.nationalNote')}</p>
    </section>
  );
}

/** Thống kê Cục Thống kê theo địa giới trước 01/7/2025: mỗi tỉnh cũ hợp thành một cột, không cộng dồn. */
function LegacyStats({ list }: { list: LegacyStat[] }) {
  const { t, indicator, num, unit } = useI18n();
  if (!list.length) return null;
  const areas = [...new Set(list.flatMap((l) => l.parts.map((p) => p.legacy_area)))];
  const status = (l: LegacyStat) => (l.data_status === 'official' ? String(l.year) : `${t(`invest.legacy.${l.data_status}`)} ${l.year}`);
  return (
    <section>
      <h2>{t('invest.legacy.title')}</h2>
      <p className="muted small">{areas.length > 1 ? t('invest.legacy.merged', { list: areas.join(', ') }) : t('invest.legacy.single')}</p>
      <table className="indicators legacy">
        <thead><tr><th />{areas.map((a) => <th key={a} className="num">{a}</th>)}<th /></tr></thead>
        <tbody>
          {list.map((l) => (
            <tr key={l.indicator_code}>
              <td>{indicator(l.indicator_code, l.indicator_name)} <span className="muted tiny">({unit(l.unit)})</span></td>
              {areas.map((a) => { const v = l.parts.find((p) => p.legacy_area === a); return <td key={a} className="num">{v ? num(Math.round(v.value * 100) / 100) : '—'}</td>; })}
              <td className="muted tiny">{status(l)} · <a href={l.source_url} target="_blank" rel="noreferrer">{t('common.source')}</a></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted tiny">{t('invest.legacy.note')}</p>
    </section>
  );
}

function ProvinceList() {
  const { t, edition, lang, num, date } = useI18n();
  const [data, setData] = useState<{ results: InvestProvince[]; national?: NationalMacro[]; sources: Attribution[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  useEffect(() => { investApi.provinces(edition.id, lang).then(setData).catch((e) => setError(e.message)); }, [edition.id, lang]);
  const rows = useMemo(() => {
    const f = filter.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
    const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
    return (data?.results ?? []).filter((p) => !f || norm(p.name).includes(f) || norm(p.name_local).includes(f));
  }, [data, filter]);
  return (
    <main>
      <h1>{t('invest.title')}</h1>
      <p className="lead">{t('invest.lead')}</p>
      <div className="guides">
        {t('invest.guides')}: {edition.officialGuides.map((g) => <a key={g.url} href={g.url} target="_blank" rel="noreferrer">{g.label}</a>)}
      </div>
      {data?.national && <NationalBlock list={data.national} />}
      <input className="filter" placeholder={t('invest.search')} value={filter} onChange={(e) => setFilter(e.target.value)} />
      {error && <div className="error">{error}</div>}
      {!data && !error && <div className="muted">{t('common.loading')}</div>}
      <div className="province-grid">
        {rows.map((p) => {
          const ind = Object.fromEntries(p.indicators.map((i) => [i.indicator_code, i]));
          const asOf = p.indicators[0]?.as_of;
          return (
            <a key={p.id} className="province-card" href={`#/invest/${encodeURIComponent(p.id)}`}>
              <h3>{provinceTitle(p, lang, t)}</h3>
              {p.name_local !== p.name && <div className="muted tiny">{p.name}</div>}
              <dl>
                {HEAD.map(([code, key]) => (
                  <div key={code}><dt>{t(key)}</dt><dd>{ind[code] ? num(ind[code].value) : <span className="muted">{t('invest.noData')}</span>}</dd></div>
                ))}
                <div><dt>{t('invest.parks')}</dt><dd>{num(p.industrial_parks ?? 0)}</dd></div>
                <div><dt>{t('invest.clusters')}</dt><dd>{num(p.industrial_clusters ?? 0)}</dd></div>
              </dl>
              {asOf && <div className="muted tiny">{t('common.asOf')} {date(asOf)}</div>}
            </a>
          );
        })}
      </div>
      <p className="muted tiny">{t('invest.aggregateNote')}</p>
      {data && <Sources list={data.sources} />}
    </main>
  );
}

function ProvinceProfile({ id }: { id: string }) {
  const { t, tl, edition, lang, num, date, indicator, unit } = useI18n();
  const [data, setData] = useState<Awaited<ReturnType<typeof investApi.province>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inquiry, setInquiry] = useState<InquiryTarget | null>(null);
  useEffect(() => { investApi.province(id, edition.id, lang).then(setData).catch((e) => setError(e.message)); }, [id, edition.id, lang]);
  if (error) return <main><a href="#/invest">{t('common.back')}</a><div className="error">{error}</div></main>;
  if (!data) return <main className="muted">{t('common.loading')}</main>;
  const p = data.province;
  return (
    <main>
      <a href="#/invest">{t('common.back')}</a>
      <h1>{provinceTitle(p, lang, t)}</h1>
      {p.name_local !== p.name && <div className="muted">{t('invest.originalName')}: {p.name}</div>}
      <div className="actions"><button className="primary" onClick={() => setInquiry({ type: 'province', id: p.id, name: p.name_local })}>{t('invest.contact')}</button></div>

      <h2>{t('invest.indicators')}</h2>
      {data.indicators.length === 0 ? <div className="muted">{t('invest.noData')}</div> : (
        <table className="indicators">
          <tbody>
            {data.indicators.map((i) => (
              <tr key={i.indicator_code}>
                <td><code>{i.indicator_code}</code> {indicator(i.indicator_code, i.indicator_name)}{lang !== 'vi' && <div className="muted tiny">{i.indicator_name}</div>}</td>
                <td className="num">{num(i.value)} <span className="muted">{unit(i.unit)}</span></td>
                <td className="muted tiny">{t('common.asOf')} {date(i.as_of)} · <a href={i.source_url} target="_blank" rel="noreferrer">{t('common.source')}</a></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="muted tiny">{t('invest.aggregateNote')}</p>

      {data.legacy_stats && <LegacyStats list={data.legacy_stats} />}

      <OcopProducts rows={data.ocop_products} counts={data.ocop_sectors} />

      <h2>{t('invest.zones')}</h2>
      {data.industrial.length === 0 ? <div className="muted">{t('invest.noZones')}</div> : (
        <ul className="zones">
          {data.industrial.map((z) => (
            <li key={z.id}>
              <div>
                <strong>{z.name_local}</strong>{z.name_local !== z.name && <span className="muted"> · {z.name}</span>}
                <div className="muted tiny">{tl('st', z.subtype)} · <span className={`status-pill s-${z.display_class}`}>{tl('d', z.display_class)}</span> <VerificationBadge status={z.verification_status} /></div>
              </div>
              <button onClick={() => setInquiry({ type: 'industrial_asset', id: z.id, name: z.name_local })}>{t('econ.inquire')}</button>
            </li>
          ))}
        </ul>
      )}
      <Sources list={data.sources} />
      {inquiry && <InquiryDialog target={inquiry} onClose={() => setInquiry(null)} />}
    </main>
  );
}

/**
 * Tên tỉnh/thành cho giao diện. Tên chính thức trong CSDL có thể mang tiền tố loại đơn vị ("Thành phố Hà Nội").
 * Giao diện ngoại ngữ: nếu chưa có tên đa ngữ từ nguồn được phép, bỏ tiền tố tiếng Việt và ghi loại đơn vị đã dịch
 * (thuật ngữ hành chính chung) — không tự dịch hay phiên âm tên riêng.
 */
export function provinceTitle(p: { name_local: string; name_local_lang?: string; province_type?: string | null }, lang: string, t: (k: string) => string): string {
  if (lang === 'vi' || p.name_local_lang !== 'vi' || !p.province_type) return p.name_local;
  const key = p.province_type === 'Thành phố' ? 'ptype.city' : p.province_type === 'Tỉnh' ? 'ptype.province' : null;
  if (!key) return p.name_local;
  const prefix = p.province_type + ' ';
  const bare = p.name_local.startsWith(prefix) ? p.name_local.slice(prefix.length) : p.name_local;
  return t(key).replace('{name}', bare);
}

/** Sản phẩm OCOP của tỉnh, lọc theo ngành chuẩn hoá (6 nhóm OCOP). Tên sản phẩm giữ nguyên tiếng Việt như nguồn. */
function OcopProducts({ rows, counts }: { rows: OcopProductRow[]; counts: Record<string, { products: number; entities: number }> }) {
  const { t, tl, date } = useI18n();
  const label = useSectorLabel();
  const [sector, setSector] = useState<string | null>(null);
  const keys = [...OCOP_SECTORS.filter((s) => counts[s]), ...(counts.unclassified ? ['unclassified'] : [])];
  const shown = sector ? rows.filter((r) => (r.sector_code ?? 'unclassified') === sector) : rows;
  return (
    <>
      <h2>{t('invest.products')}</h2>
      {rows.length === 0 ? <div className="muted">{t('invest.noProducts')}</div> : (
        <>
          <div className="sector-filter-row">
            <button className={sector === null ? 'chip active' : 'chip'} onClick={() => setSector(null)}>{t('sector.all')} ({rows.length})</button>
            {keys.map((k) => (
              <button key={k} className={sector === k ? 'chip active' : 'chip'} onClick={() => setSector(k)}>
                {label(k)} ({counts[k].products})
              </button>
            ))}
          </div>
          <table className="products-table">
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className={r.public_status !== 'valid' ? 'dim' : ''}>
                  <td>
                    <strong>{r.product_name}</strong> {r.star_rating && <span className="stars">{'★'.repeat(r.star_rating)}</span>}
                    <div className="muted tiny">{t('invest.producer')}: {r.entity_name} · {tl('et', r.entity_type)}</div>
                    {r.profile_description && Object.keys(r.profile_description).length > 0 && (
                      <div className="tiny"><span className="self-badge tiny">{t('bizpub.selfDeclared')}</span> <SelfText value={r.profile_description} /></div>
                    )}
                    {r.entity_seeking && r.entity_seeking.length > 0 && (
                      <div className="tiny">{t('bizpub.seeking')}: {r.entity_seeking.map((x) => t(`bizpub.seek.${x}`)).join(', ')}</div>
                    )}
                  </td>
                  <td><span className={`sector-chip sc-${r.sector_code ?? 'none'}`}>{label(r.sector_code)}</span>
                    {r.product_group && <div className="muted tiny">{t('sector.sourceGroup')}: {r.product_group}</div>}</td>
                  <td className="muted tiny">
                    <span className={`cert c-${r.public_status}`}>{tl('cert', r.public_status)}</span>
                    {r.valid_until && ` · ${t('econ.validUntil', { d: date(r.valid_until) })}`}
                    {' · '}<VerificationBadge status={r.verification_status} />
                    {' · '}<a href={r.source_url} target="_blank" rel="noreferrer">{t('common.source')}</a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted tiny">{t('invest.productsNote')}</p>
        </>
      )}
    </>
  );
}
