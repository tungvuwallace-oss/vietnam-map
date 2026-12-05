import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import { App } from './App';
import { AdminPage } from './components/AdminPage';
import { EconAdminPage } from './components/EconAdminPage';
import { CoveragePage } from './components/CoveragePage';

// Bản đồ dùng hash "#zoom/lat/lng"; các trang khác dùng "#/…".
function page() {
  const h = window.location.hash;
  if (h.startsWith('#/admin/econ')) return <EconAdminPage />;
  if (h.startsWith('#/admin')) return <AdminPage />;
  if (h.startsWith('#/coverage')) return <CoveragePage />;
  return <App />;
}

createRoot(document.getElementById('root')!).render(<StrictMode>{page()}</StrictMode>);
