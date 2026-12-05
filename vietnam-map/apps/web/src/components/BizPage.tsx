// Cổng doanh nghiệp: "#/biz" (đăng nhập/đăng ký hoặc bảng điều khiển), "#/biz/verify?token=", "#/biz/reset?token=",
// "#/biz/forgot", "#/biz/claim/<entityId>", "#/biz/entity/<entityId>".
// Giao diện cổng dùng tiếng Việt hoặc tiếng Anh (người dùng là doanh nghiệp Việt Nam), độc lập với phiên bản thị trường.

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { BIZ_SEEKING, BIZ_EMPLOYEE_RANGES, LANGS, passwordProblem, type Lang } from '@vnmap/core';
import { translate, LANG_NAME } from '../i18n';
import { bizApi, bizToken, BizError } from '../bizApi';
import { TopNav } from './LangBar';
import { SectorChips } from './SectorChips';

type PL = 'vi' | 'en';
const store = { get: () => { try { return (localStorage.getItem('vnmap.biz.lang') as PL) ?? null; } catch { return null; } }, set: (l: PL) => { try { localStorage.setItem('vnmap.biz.lang', l); } catch { /* */ } } };

function route() {
  const h = window.location.hash.replace(/^#\/biz\/?/, '');
  const [path, qs] = h.split('?');
  const [view, ...rest] = (path ?? '').split('/');
  return { view: view || '', arg: decodeURIComponent(rest.join('/')), q: new URLSearchParams(qs ?? '') };
}
const go = (h: string) => { window.location.hash = h; };

export function BizPage() {
  const [pl, setPl] = useState<PL>(() => store.get() ?? (document.documentElement.lang === 'vi' ? 'vi' : 'en'));
  const t = (k: string, v?: Record<string, string | number>) => translate(pl, k, v);
  const [r, setR] = useState(route);
  const [authed, setAuthed] = useState(Boolean(bizToken()));
  useEffect(() => { const h = () => setR(route()); window.addEventListener('hashchange', h); return () => window.removeEventListener('hashchange', h); }, []);
  const ctx = { t, pl, authed, setAuthed };

  let body: ReactNode;
  if (r.view === 'verify') body = <Verify {...ctx} token={r.q.get('token') ?? ''} />;
  else if (r.view === 'reset') body = <Reset {...ctx} token={r.q.get('token') ?? ''} />;
  else if (r.view === 'forgot') body = <Forgot {...ctx} />;
  else if (!authed) body = <Auth {...ctx} />;
  else if (r.view === 'entity' && r.arg) body = <EntityEditor {...ctx} id={r.arg} key={r.arg} />;
  else body = <Dashboard {...ctx} claimId={r.view === 'claim' ? r.arg : ''} key={r.view === 'claim' ? r.arg : 'home'} />;

  return (
    <div className="page invest biz">
      <header className="page-head">
        <div className="brand">{t('brand')}</div>
        <TopNav current="biz" lang={pl} />
        <div className="langbar">
          <select aria-label="Language" value={pl} onChange={(e) => { const l = e.target.value as PL; setPl(l); store.set(l); }}>
            <option value="vi">Tiếng Việt</option><option value="en">English</option>
          </select>
          {authed && <button onClick={async () => { await bizApi.logout().catch(() => {}); setAuthed(false); go('#/biz'); }}>{t('biz.logout')}</button>}
        </div>
      </header>
      <h1>{t('biz.title')}</h1>
      {body}
    </div>
  );
}

interface Ctx { t: (k: string, v?: Record<string, string | number>) => string; pl: PL; authed: boolean; setAuthed: (b: boolean) => void }

function errText(t: Ctx['t'], e: unknown): string {
  if (e instanceof BizError && e.code && t(`err.${e.code}`) !== `err.${e.code}`) return t(`err.${e.code}`);
  return (e as Error).message;
}

function DevLink({ t, token, path }: { t: Ctx['t']; token?: string; path: string }) {
  if (!token) return null;
  return <div className="muted small">{t('biz.devToken')}: <a href={`#/biz/${path}?token=${encodeURIComponent(token)}`}>#/biz/{path}</a></div>;
}

function Auth({ t, pl, setAuthed }: Ctx) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [terms, setTerms] = useState(false);
  const [msg, setMsg] = useState<ReactNode>(null);
  const [err, setErr] = useState<string | null>(null);
  const [unverified, setUnverified] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(null); setMsg(null); setUnverified(false); setBusy(true);
    try {
      if (mode === 'login') {
        await bizApi.login(email, password);
        setAuthed(true);
      } else {
        const p = passwordProblem(password);
        if (p) throw new BizError(p, 400, p);
        const { terms_version } = await bizApi.terms();
        const r = await bizApi.register({ email, password, display_name: name, accept_terms: terms, terms_version, lang: pl });
        setMsg(<>{t('biz.checkEmail')}<DevLink t={t} token={r.dev_token} path="verify" /></>);
      }
    } catch (e2) {
      if (e2 instanceof BizError && e2.code === 'email_unverified') setUnverified(true);
      setErr(errText(t, e2));
    } finally { setBusy(false); }
  }

  return (
    <main className="biz-auth">
      <p className="lead">{t('biz.lead')}</p>
      <div className="tabs">
        <button className={mode === 'login' ? 'primary' : ''} onClick={() => setMode('login')}>{t('biz.login')}</button>
        <button className={mode === 'register' ? 'primary' : ''} onClick={() => setMode('register')}>{t('biz.register')}</button>
      </div>
      <form onSubmit={submit} className="biz-form">
        <label>{t('biz.email')}<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label>{t('biz.password')}<input type="password" required autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {mode === 'register' && (
          <>
            <div className="muted small">{t('biz.passwordHint')}</div>
            <label>{t('biz.displayName')}<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label>
            <label className="check"><input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} /> <span>{t('biz.terms')}</span></label>
          </>
        )}
        <button className="primary" disabled={busy || (mode === 'register' && !terms)}>{mode === 'login' ? t('biz.login') : t('biz.register')}</button>
        {mode === 'login' && <a href="#/biz/forgot" className="small">{t('biz.forgot')}</a>}
        {err && <div className="error">{err}</div>}
        {unverified && <button type="button" className="link" onClick={async () => { const r = await bizApi.resend(email, pl).catch(() => ({} as any)); setMsg(<>{t('biz.checkEmail')}<DevLink t={t} token={r.dev_token} path="verify" /></>); }}>{t('biz.resend')}</button>}
        {msg && <div className="ok">{msg}</div>}
      </form>
    </main>
  );
}

/** Token xác minh chỉ dùng một lần: giữ promise theo token để StrictMode (effect chạy 2 lần) không gửi lại. */
const verifying = new Map<string, Promise<unknown>>();

function Verify({ t, token }: Ctx & { token: string }) {
  const [state, setState] = useState<'busy' | 'ok' | string>('busy');
  useEffect(() => {
    if (!verifying.has(token)) verifying.set(token, bizApi.verify(token));
    verifying.get(token)!.then(() => setState('ok')).catch((e) => setState(e.message));
  }, [token]);
  return <main>{state === 'busy' ? <div className="muted">…</div> : state === 'ok' ? <div className="ok">{t('biz.verified')} <a href="#/biz">{t('biz.login')}</a></div> : <div className="error">{state}</div>}</main>;
}

function Forgot({ t, pl }: Ctx) {
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState<ReactNode>(null);
  return (
    <main>
      <form className="biz-form" onSubmit={async (e) => { e.preventDefault(); try { const r = await bizApi.forgot(email, pl); setMsg(<>{t('biz.checkEmail')}<DevLink t={t} token={r.dev_token} path="reset" /></>); } catch (e2) { setMsg(<span className="error">{errText(t, e2)}</span>); } }}>
        <label>{t('biz.email')}<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <button className="primary">{t('biz.sendReset')}</button>
        <a href="#/biz" className="small">{t('biz.back')}</a>
        {msg && <div className="ok">{msg}</div>}
      </form>
    </main>
  );
}

function Reset({ t, token, setAuthed }: Ctx & { token: string }) {
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState<ReactNode>(null);
  return (
    <main>
      <form className="biz-form" onSubmit={async (e) => {
        e.preventDefault();
        try { await bizApi.reset(token, pw); setAuthed(false); try { localStorage.removeItem('vnmap.biz.session'); } catch { /* */ } setMsg(<span className="ok">{t('biz.resetDone')} <a href="#/biz">{t('biz.login')}</a></span>); }
        catch (e2) { setMsg(<span className="error">{errText(t, e2)}</span>); }
      }}>
        <label>{t('biz.newPassword')}<input type="password" required autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        <div className="muted small">{t('biz.passwordHint')}</div>
        <button className="primary">{t('biz.setPassword')}</button>
        {msg}
      </form>
    </main>
  );
}

function Dashboard({ t, setAuthed, claimId }: Ctx & { claimId: string }) {
  const [me, setMe] = useState<Awaited<ReturnType<typeof bizApi.me>> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => bizApi.me().then(setMe).catch((e) => { if (e instanceof BizError && e.status === 401) setAuthed(false); else setErr(e.message); });
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <div className="error">{err}</div>;
  if (!me) return <div className="muted">…</div>;
  return (
    <main>
      <p className="muted">{me.account.display_name ? `${me.account.display_name} · ` : ''}{me.account.email}</p>
      <h2>{t('biz.myProfiles')}</h2>
      {me.claims.length === 0 && <p className="muted">{t('biz.noClaims')}</p>}
      <ul className="biz-claims">
        {me.claims.map((c) => (
          <li key={c.id}>
            <div><strong>{c.entity_name}</strong> <span className="muted">· {c.province ?? ''}</span></div>
            <div className="small-line">
              <span className={`claim-status cs-${c.status}`}>{t(`biz.status.${c.status}`)}</span>
              {c.review_note && <span className="muted"> · {c.review_note}</span>}
            </div>
            <div className="actions">
              {c.status === 'approved' && <a className="button primary" href={`#/biz/entity/${encodeURIComponent(c.entity_id)}`}>{t('biz.edit')}</a>}
              {(c.status === 'pending' || c.status === 'approved') && (
                <button onClick={async () => { if (window.confirm(t('biz.confirmWithdraw'))) { await bizApi.withdraw(c.id); load(); } }}>
                  {c.status === 'pending' ? t('biz.withdraw') : t('biz.giveUp')}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      <ClaimForm t={t} preset={claimId} onDone={load} />
      <AccountBox t={t} onDeleted={() => setAuthed(false)} />
    </main>
  );
}

function ClaimForm({ t, preset, onDone }: { t: Ctx['t']; preset: string; onDone: () => void }) {
  const [q, setQ] = useState(preset);
  const [results, setResults] = useState<any[]>([]);
  const [pick, setPick] = useState<any>(null);
  const [role, setRole] = useState('');
  const [evidence, setEvidence] = useState('');
  const [phone, setPhone] = useState('');
  const [msg, setMsg] = useState<ReactNode>(null);
  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return; }
    const h = setTimeout(() => bizApi.findEntities(q.trim()).then((r) => {
      setResults(r.results);
      if (preset && !pick) { const m = r.results.find((x) => x.id === preset); if (m) setPick(m); }
    }).catch(() => setResults([])), 300);
    return () => clearTimeout(h);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section>
      <h2>{t('biz.claimTitle')}</h2>
      <input placeholder={t('biz.claimSearch')} value={q} onChange={(e) => { setQ(e.target.value); setPick(null); }} />
      {!pick && results.length > 0 && (
        <ul className="biz-results">
          {results.map((r) => (
            <li key={r.id}><button className="link" onClick={() => setPick(r)}>{r.display_name}</button> <span className="muted">· {[r.commune, r.province].filter(Boolean).join(', ')} · {r.products} SP</span></li>
          ))}
        </ul>
      )}
      {pick && (
        <form className="biz-form" onSubmit={async (e) => {
          e.preventDefault();
          try { await bizApi.claim({ entity_id: pick.id, role_title: role, evidence, contact_phone: phone }); setMsg(<span className="ok">{t('biz.claimSent')}</span>); setPick(null); setQ(''); onDone(); }
          catch (e2) { setMsg(<span className="error">{(e2 as Error).message}</span>); }
        }}>
          <div><strong>{pick.display_name}</strong> <span className="muted">· {pick.province}</span></div>
          <label>{t('biz.roleTitle')}<input value={role} maxLength={120} onChange={(e) => setRole(e.target.value)} /></label>
          <label>{t('biz.evidence')}<textarea required rows={2} maxLength={1000} value={evidence} onChange={(e) => setEvidence(e.target.value)} /></label>
          <label>{t('biz.contactPhone')}<input value={phone} maxLength={40} inputMode="tel" onChange={(e) => setPhone(e.target.value)} /></label>
          <button className="primary">{t('biz.sendClaim')}</button>
        </form>
      )}
      {msg}
    </section>
  );
}

function AccountBox({ t, onDeleted }: { t: Ctx['t']; onDeleted: () => void }) {
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState('');
  const [err, setErr] = useState<string | null>(null);
  return (
    <section className="biz-account">
      <h2>{t('biz.account')}</h2>
      {!open ? <button onClick={() => setOpen(true)}>{t('biz.deleteAccount')}</button> : (
        <form className="biz-form" onSubmit={async (e) => { e.preventDefault(); try { await bizApi.deleteAccount(pw); onDeleted(); go('#/biz'); } catch (e2) { setErr((e2 as Error).message); } }}>
          <div className="muted small">{t('biz.deleteConfirm')}</div>
          <input type="password" required value={pw} onChange={(e) => setPw(e.target.value)} />
          <button className="danger">{t('biz.deleteAccount')}</button>
          {err && <div className="error">{err}</div>}
        </form>
      )}
    </section>
  );
}

function LangTabs({ value, onChange, label, rows = 4, max }: { value: Partial<Record<Lang, string>>; onChange: (v: Partial<Record<Lang, string>>) => void; label: string; rows?: number; max: number }) {
  const [l, setL] = useState<Lang>('vi');
  return (
    <div className="lang-tabs">
      <div className="small"><strong>{label}</strong></div>
      <div className="tabs small">
        {LANGS.map((x) => <button type="button" key={x} className={x === l ? 'primary' : ''} onClick={() => setL(x)}>{LANG_NAME[x]}{value[x] ? ' ✓' : ''}</button>)}
      </div>
      <textarea rows={rows} maxLength={max} lang={x2html(l)} value={value[l] ?? ''} onChange={(e) => onChange({ ...value, [l]: e.target.value })} />
    </div>
  );
}
const x2html = (l: Lang) => (l === 'zh' ? 'zh-CN' : l);

function EntityEditor({ t, pl, id, setAuthed }: Ctx & { id: string }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof bizApi.entity>> | null>(null);
  const [f, setF] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [history, setHistory] = useState<any[] | null>(null);

  const load = () => bizApi.entity(id).then((d) => {
    setData(d);
    const p = d.profile ?? {};
    setF({
      description: p.description ?? {}, cooperation_note: p.cooperation_note ?? {}, seeking: p.seeking ?? [],
      website: p.website ?? '', public_email: p.public_email ?? '', public_phone: p.public_phone ?? '',
      founded_year: p.founded_year ?? '', employees_range: p.employees_range ?? '', annual_capacity: p.annual_capacity ?? '',
      export_markets: (p.export_markets ?? []).join(', '), certifications: (p.certifications ?? []).join('\n'),
      lat: p.location_lat ?? '', lng: p.location_lng ?? '',
    });
  }).catch((e) => { if (e instanceof BizError && e.status === 401) setAuthed(false); else setErr(e.message); });
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (err) return <main><a href="#/biz">{t('biz.back')}</a><div className="error">{err}</div></main>;
  if (!data || !f) return <main className="muted">…</main>;
  const o = data.official;
  const p = data.profile;
  const set = (k: string, v: unknown) => setF({ ...f, [k]: v });

  async function save(e: FormEvent) {
    e.preventDefault(); setErr(null); setSaved(null);
    const hasLoc = String(f.lat).trim() !== '' && String(f.lng).trim() !== '';
    try {
      await bizApi.saveEntity(id, {
        description: f.description, cooperation_note: f.cooperation_note, seeking: f.seeking,
        website: f.website, public_email: f.public_email, public_phone: f.public_phone,
        founded_year: f.founded_year === '' ? null : Number(f.founded_year), employees_range: f.employees_range || null, annual_capacity: f.annual_capacity,
        export_markets: String(f.export_markets).split(/[,\s]+/).filter(Boolean),
        certifications: String(f.certifications).split('\n').map((s: string) => s.trim()).filter(Boolean),
        location: hasLoc ? { lat: Number(f.lat), lng: Number(f.lng) } : null,
      });
      setSaved(t('biz.saved')); load();
    } catch (e2) { setErr((e2 as Error).message); }
  }

  return (
    <main className="biz-editor">
      <a href="#/biz">{t('biz.back')}</a>
      <h2>{o.display_name}</h2>
      {p?.hidden && <div className="error">{t('biz.hiddenByAdmin', { reason: p.hidden_reason ?? '' })}</div>}
      <section className="official">
        <h3>{t('biz.official')}</h3>
        <p className="muted small">{t('biz.officialNote')}</p>
        <dl>
          <dt>{t('econ.province')}</dt><dd>{[o.commune_name_current, o.province_name_current].filter(Boolean).join(', ')}</dd>
          {o.address_current && <><dt>{t('econ.address')}</dt><dd>{o.address_current}</dd></>}
          <dt>Nguồn / Source</dt><dd><a href={o.source_url} target="_blank" rel="noreferrer">{o.source_id}</a></dd>
        </dl>
        <a href={`?ocop=${encodeURIComponent(id)}#6/16/106`} target="_blank" rel="noreferrer" className="small">{t('biz.viewPublic')}</a>
      </section>

      <form className="biz-form" onSubmit={save}>
        <h3>{t('biz.selfInfo')}</h3>
        <LangTabs label={t('biz.descByLang')} value={f.description} onChange={(v) => set('description', v)} rows={6} max={4000} />
        <LangTabs label={t('biz.coopByLang')} value={f.cooperation_note} onChange={(v) => set('cooperation_note', v)} rows={3} max={2000} />
        <fieldset>
          <legend>{t('biz.seeking')}</legend>
          {BIZ_SEEKING.map((s) => (
            <label key={s} className="check inline">
              <input type="checkbox" checked={f.seeking.includes(s)} onChange={(e) => set('seeking', e.target.checked ? [...f.seeking, s] : f.seeking.filter((x: string) => x !== s))} />
              {t(`bizpub.seek.${s}`)}
            </label>
          ))}
        </fieldset>
        <div className="grid2">
          <label>{t('bizpub.founded')}<input type="number" min={1900} max={new Date().getFullYear()} value={f.founded_year} onChange={(e) => set('founded_year', e.target.value)} /></label>
          <label>{t('bizpub.employees')}<select value={f.employees_range} onChange={(e) => set('employees_range', e.target.value)}><option value="">—</option>{BIZ_EMPLOYEE_RANGES.map((r) => <option key={r}>{r}</option>)}</select></label>
          <label>{t('bizpub.capacity')}<input maxLength={300} value={f.annual_capacity} onChange={(e) => set('annual_capacity', e.target.value)} /></label>
          <label>{t('biz.exportMarkets')}<input value={f.export_markets} onChange={(e) => set('export_markets', e.target.value)} /></label>
        </div>
        <label>{t('biz.certs')}<textarea rows={3} value={f.certifications} onChange={(e) => set('certifications', e.target.value)} /></label>
        <fieldset>
          <legend>{t('biz.publicContact')}</legend>
          <div className="grid2">
            <label>{t('bizpub.website')}<input value={f.website} maxLength={300} onChange={(e) => set('website', e.target.value)} /></label>
            <label>{t('bizpub.email')}<input type="email" value={f.public_email} onChange={(e) => set('public_email', e.target.value)} /></label>
            <label>{t('bizpub.phone')}<input value={f.public_phone} inputMode="tel" onChange={(e) => set('public_phone', e.target.value)} /></label>
          </div>
        </fieldset>
        <fieldset>
          <legend>{t('biz.location')}</legend>
          <p className="muted small">{t('biz.locationNote')}</p>
          {p?.location_status && <div className={`claim-status cs-${p.location_status === 'approved' ? 'approved' : p.location_status === 'rejected' ? 'rejected' : 'pending'}`}>{t(`biz.locStatus.${p.location_status}`)}</div>}
          <div className="grid2">
            <label>{t('biz.lat')}<input inputMode="decimal" value={f.lat} onChange={(e) => set('lat', e.target.value)} /></label>
            <label>{t('biz.lng')}<input inputMode="decimal" value={f.lng} onChange={(e) => set('lng', e.target.value)} /></label>
          </div>
          {(f.lat !== '' || f.lng !== '') && <button type="button" className="link" onClick={() => setF({ ...f, lat: '', lng: '' })}>{t('biz.removeLocation')}</button>}
        </fieldset>
        <button className="primary">{t('biz.save')}</button>
        {saved && <span className="ok"> {saved}</span>}
        {err && <div className="error">{err}</div>}
      </form>

      <h3>{t('biz.products')} ({data.products.length})</h3>
      {data.products.map((pr) => <ProductEditor key={pr.id} t={t} pl={pl} product={pr} />)}

      <h3>{t('biz.history')}</h3>
      {history === null ? <button onClick={() => bizApi.revisions(id).then((r) => setHistory(r.results))}>{t('biz.history')}</button> : (
        <ul className="muted small">{history.map((h) => <li key={h.id}>{new Date(h.created_at).toLocaleString()} · {h.actor}{h.product_id ? ` · ${h.product_id}` : ''}</li>)}</ul>
      )}
    </main>
  );
}

function ProductEditor({ t, pl, product }: { t: Ctx['t']; pl: PL; product: any }) {
  const p = product.profile ?? {};
  const [f, setF] = useState({ description: p.description ?? {}, specifications: p.specifications ?? '', annual_output: p.annual_output ?? '', min_order: p.min_order ?? '' });
  const [msg, setMsg] = useState<ReactNode>(null);
  return (
    <form className="biz-form product-edit" onSubmit={async (e) => {
      e.preventDefault();
      try { await bizApi.saveProduct(product.id, f); setMsg(<span className="ok">{t('biz.saved')}</span>); } catch (e2) { setMsg(<span className="error">{(e2 as Error).message}</span>); }
    }}>
      <div>
        <strong>{product.product_name}</strong> {product.star_rating && <span className="stars">{'★'.repeat(product.star_rating)}</span>}{' '}
        {product.sector_code && <SectorChips codes={[product.sector_code]} lang={pl} />}
        <div className="muted small">{product.recognition_decision_no ?? ''} {product.valid_until ? `· ${product.valid_until}` : ''} · {product.public_status}</div>
      </div>
      {p.hidden && <div className="error">{t('biz.hiddenByAdmin', { reason: p.hidden_reason ?? '' })}</div>}
      <LangTabs label={t('biz.productDesc')} value={f.description} onChange={(v) => setF({ ...f, description: v })} rows={3} max={4000} />
      <div className="grid2">
        <label>{t('bizpub.specs')}<input maxLength={300} value={f.specifications} onChange={(e) => setF({ ...f, specifications: e.target.value })} /></label>
        <label>{t('bizpub.output')}<input maxLength={300} value={f.annual_output} onChange={(e) => setF({ ...f, annual_output: e.target.value })} /></label>
        <label>{t('bizpub.minOrder')}<input maxLength={300} value={f.min_order} onChange={(e) => setF({ ...f, min_order: e.target.value })} /></label>
      </div>
      <button>{t('biz.save')}</button> {msg}
    </form>
  );
}
