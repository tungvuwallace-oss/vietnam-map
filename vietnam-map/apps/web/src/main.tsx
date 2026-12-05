import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import { App } from './App';
import { AdminPage } from './components/AdminPage';

const isAdmin = window.location.hash.startsWith('#/admin');

createRoot(document.getElementById('root')!).render(
  <StrictMode>{isAdmin ? <AdminPage /> : <App />}</StrictMode>,
);
