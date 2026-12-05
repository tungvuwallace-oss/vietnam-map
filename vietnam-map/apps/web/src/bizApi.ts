// Client cổng doanh nghiệp (/api/biz/*). Token phiên lưu ở localStorage; đăng xuất hoặc hết hạn thì xoá.

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:3001';
const KEY = 'vnmap.biz.session';

export class BizError extends Error {
  constructor(message: string, public status: number, public code?: string, public errors?: string[]) { super(message); }
}

export function bizToken(): string | null {
  try { return localStorage.getItem(KEY); } catch { return null; }
}
function setToken(t: string | null) {
  try { if (t) localStorage.setItem(KEY, t); else localStorage.removeItem(KEY); } catch { /* */ }
}

async function call<T>(method: string, path: string, body?: unknown, admin?: string): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  const tok = admin ?? bizToken();
  if (tok) headers.authorization = `Bearer ${tok}`;
  const res = await fetch(`${API}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (res.status === 204) return undefined as T;
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !admin && j.code === 'auth_required') setToken(null);
    throw new BizError(j.errors?.join('; ') ?? j.error ?? `HTTP ${res.status}`, res.status, j.code, j.errors);
  }
  return j as T;
}

export const bizApi = {
  terms: () => call<{ terms_version: string }>('GET', '/api/biz/terms'),
  register: (b: { email: string; password: string; display_name?: string; accept_terms: boolean; terms_version: string; lang: string }) =>
    call<{ ok: true; dev_token?: string }>('POST', '/api/biz/register', b),
  verify: (token: string) => call('POST', '/api/biz/verify', { token }),
  resend: (email: string, lang: string) => call<{ dev_token?: string }>('POST', '/api/biz/verify/resend', { email, lang }),
  login: async (email: string, password: string) => {
    const r = await call<{ token: string; account: any }>('POST', '/api/biz/login', { email, password });
    setToken(r.token);
    return r;
  },
  logout: async () => { try { await call('POST', '/api/biz/logout'); } finally { setToken(null); } },
  forgot: (email: string, lang: string) => call<{ dev_token?: string }>('POST', '/api/biz/password/forgot', { email, lang }),
  reset: (token: string, password: string) => call('POST', '/api/biz/password/reset', { token, password }),
  me: () => call<{ account: any; claims: any[]; terms_version: string }>('GET', '/api/biz/me'),
  deleteAccount: async (password: string) => { await call('DELETE', '/api/biz/me', { password }); setToken(null); },
  findEntities: (q: string) => call<{ results: any[] }>('GET', `/api/biz/entities?q=${encodeURIComponent(q)}`),
  claim: (b: { entity_id: string; role_title?: string; evidence: string; contact_phone?: string }) => call('POST', '/api/biz/claims', b),
  withdraw: (id: number) => call('DELETE', `/api/biz/claims/${id}`),
  entity: (id: string) => call<{ official: any; profile: any; products: any[] }>('GET', `/api/biz/entities/${encodeURIComponent(id)}`),
  saveEntity: (id: string, b: unknown) => call<any>('PUT', `/api/biz/entities/${encodeURIComponent(id)}/profile`, b),
  saveProduct: (id: string, b: unknown) => call<any>('PUT', `/api/biz/products/${encodeURIComponent(id)}/profile`, b),
  revisions: (id: string) => call<{ results: any[] }>('GET', `/api/biz/entities/${encodeURIComponent(id)}/revisions`),
};

/** Quản trị cổng doanh nghiệp (/admin/biz/*), dùng token quản trị. */
export const bizAdminApi = {
  claims: (tok: string, status?: string) => call<{ results: any[] }>('GET', `/admin/biz/claims${status ? `?status=${status}` : ''}`, undefined, tok),
  decide: (tok: string, id: number, status: string, note?: string) => call('PATCH', `/admin/biz/claims/${id}`, { status, note }, tok),
  profiles: (tok: string, locationStatus?: string) => call<{ results: any[] }>('GET', `/admin/biz/profiles${locationStatus ? `?location_status=${locationStatus}` : ''}`, undefined, tok),
  patchProfile: (tok: string, id: string, b: unknown) => call('PATCH', `/admin/biz/entity-profiles/${encodeURIComponent(id)}`, b, tok),
  accounts: (tok: string) => call<{ results: any[] }>('GET', '/admin/biz/accounts', undefined, tok),
  setAccount: (tok: string, id: number, status: string) => call('PATCH', `/admin/biz/accounts/${id}`, { status }, tok),
};
