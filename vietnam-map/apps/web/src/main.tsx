import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import { App } from './App';
import { AdminPage } from './components/AdminPage';
import { EconAdminPage } from './components/EconAdminPage';
import { CoveragePage } from './components/CoveragePage';
import { InvestPage } from './components/InvestPage';
import { InvestAdminPage } from './components/InvestAdminPage';
import { BizPage } from './components/BizPage';
import { BizAdminPage } from './components/BizAdminPage';

// Bản đồ dùng hash "#zoom/lat/lng"; các trang khác dùng "#/…".
function page() {
  const h = window.location.hash;
  if (h.startsWith('#/admin/econ')) return <EconAdminPage />;
  if (h.startsWith('#/admin/invest')) return <InvestAdminPage />;
  if (h.startsWith('#/admin/biz')) return <BizAdminPage />;
  if (h.startsWith('#/admin')) return <AdminPage />;
  if (h.startsWith('#/coverage')) return <CoveragePage />;
  if (h.startsWith('#/invest')) return <InvestPage />;
  if (h.startsWith('#/biz')) return <BizPage />;
  return <App />;
}

const root = createRoot(document.getElementById('root')!);
const render = () => root.render(<StrictMode>{page()}</StrictMode>);
// Chuyển giữa các trang "#/…" (bản đồ dùng "#zoom/lat/lng" nên không render lại khi kéo bản đồ).
let last = window.location.hash.startsWith('#/') ? window.location.hash.split('/')[1] : 'map';
window.addEventListener('hashchange', () => {
  const now = window.location.hash.startsWith('#/') ? window.location.hash.split('/')[1] : 'map';
  if (now !== last) { last = now; render(); }
});
render();
