import type { TravelMode } from '@vnmap/core';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:3001';

export interface PlaceHit {
  id: number;
  name: string;
  address?: string;
  province?: string;
  category: string;
  subcategory?: string;
  verified: boolean;
  location: { lat: number; lon: number };
}

export interface Place {
  id: number;
  name: string;
  category: string;
  subcategory?: string;
  address?: string;
  province?: string;
  phone?: string;
  website?: string;
  opening_hours?: string;
  verified: boolean;
  lat: number;
  lng: number;
  ocop?: Array<{ name: string; stars: number }> | null;
}

export interface Route {
  distanceKm: number;
  durationS: number;
  geometry: { type: 'LineString'; coordinates: Array<[number, number]> };
  steps: Array<{ text: string; distanceKm: number; durationS: number }>;
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${API}${path}`, { signal });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Lỗi ${res.status}`);
  return body as T;
}

export const api = {
  search: (q: string, near?: { lat: number; lng: number }, signal?: AbortSignal) => {
    const p = new URLSearchParams({ q, limit: '8' });
    if (near) { p.set('lat', String(near.lat)); p.set('lng', String(near.lng)); }
    return get<{ results: PlaceHit[] }>(`/search?${p}`, signal);
  },
  place: (id: number) => get<Place>(`/places/${id}`),
  reverse: (lat: number, lng: number) =>
    get<{ address: { housenumber: string; street?: string } | null; place: { id: number; name: string } | null; admin: Array<{ name: string; level: number }> | null }>(
      `/reverse?lat=${lat}&lng=${lng}`,
    ),
  route: (from: [number, number], to: [number, number], mode: TravelMode, lang = 'vi') =>
    get<{ routes: Route[] }>(`/route?from=${from.join(',')}&to=${to.join(',')}&mode=${mode}&lang=${lang}`),
  contribute: async (kind: string, payload: Record<string, unknown>) => {
    const res = await fetch(`${API}/contributions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind, payload, deviceId: deviceId() }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.errors?.join(', ') ?? body.error ?? 'Gửi thất bại');
    return body as { id: number; risk: string; status: string };
  },
  admin: {
    list: (token: string) =>
      fetch(`${API}/admin/contributions`, { headers: { authorization: `Bearer ${token}` } }).then(async (r) => {
        if (!r.ok) throw new Error(r.status === 401 ? 'Token không đúng' : `Lỗi ${r.status}`);
        return (await r.json()) as { results: any[] };
      }),
    review: (token: string, id: number, decision: 'approved' | 'rejected', note?: string) =>
      fetch(`${API}/admin/contributions/${id}/review`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ decision, note }),
      }).then((r) => { if (!r.ok) throw new Error(`Lỗi ${r.status}`); }),
  },
};

/** Id ẩn danh theo trình duyệt — dùng để tính uy tín người đóng góp ở GĐ1. */
function deviceId(): string {
  try {
    let id = localStorage.getItem('vnmap.device');
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem('vnmap.device', id);
    }
    return id;
  } catch {
    return 'anonymous';
  }
}
