import { useState, type ReactNode } from 'react';

export function AdminNav({ current }: { current: 'contrib' | 'econ' | 'coverage' | 'invest' | 'biz' }) {
  const link = (key: typeof current, href: string, label: string) =>
    key === current ? <strong>{label}</strong> : <a href={href} onClick={() => setTimeout(() => window.location.reload())}>{label}</a>;
  return (
    <nav className="admin-nav">
      <a href="#" onClick={() => setTimeout(() => window.location.reload())}>← Bản đồ</a>
      {link('contrib', '#/admin', 'Góp ý người dùng')}
      {link('econ', '#/admin/econ', 'Dữ liệu OCOP · KCN · CCN')}
      {link('invest', '#/admin/invest', 'Nhà đầu tư · Đồng bộ nguồn')}
      {link('biz', '#/admin/biz', 'Cổng doanh nghiệp')}
      {link('coverage', '#/coverage', 'Độ phủ dữ liệu')}
    </nav>
  );
}

/** Token quản trị lưu trong sessionStorage (mất khi đóng tab). */
export function useAdminToken(): [string, (t: string) => void, ReactNode] {
  const [token, setTokenState] = useState(() => { try { return sessionStorage.getItem('vnmap.admin') ?? ''; } catch { return ''; } });
  const setToken = (t: string) => { setTokenState(t); try { sessionStorage.setItem('vnmap.admin', t); } catch { /* */ } };
  const input = <input type="password" placeholder="Token quản trị" value={token} onChange={(e) => setToken(e.target.value)} />;
  return [token, setToken, input];
}
