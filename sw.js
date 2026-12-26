// Service worker: vỏ ứng dụng + phông chữ + ảnh video. Các gói bản đồ do trang tự lưu vào cache "food-packs".
const SHELL = 'food-shell-9290c42325';
const IMAGES = 'food-images';
const RANGES = ['0-255', '256-511', '512-767', '768-1023', '7680-7935', '8192-8447'];
const FILES = ['./', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'packs/index.json', 'packs/sea.geojson', 'picks.json',
  ...['Regular', 'Medium'].flatMap((w) => RANGES.map((r) => `fonts/Noto%20Sans%20${w}/${r}.pbf`)), "assets/chakra-petch-latin-500-normal-BR1ody1F.woff2","assets/chakra-petch-latin-700-normal-CnDBPjkL.woff2","assets/chakra-petch-latin-500-normal-CnUQnZ4D.woff","assets/chakra-petch-vietnamese-700-normal-gQuUA8Wu.woff","assets/chakra-petch-latin-700-normal-D1s_c2du.woff","assets/chakra-petch-vietnamese-500-normal-BVzUBLGs.woff","assets/index-Dfiuu3-W.css","assets/index-Dz_O7g9X.js","assets/route.worker-fHFCd3fZ.js"];

self.addEventListener('install', (e) => {
  // cache: 'reload' để không lấy nhầm bản cũ trong HTTP cache
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('food-shell-') && k !== SHELL).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

/** Ưu tiên bản mới trên mạng, quá 4 giây hoặc mất mạng thì dùng bản đã lưu. */
async function networkFirst(req, key) {
  const c = await caches.open(SHELL);
  try {
    const res = await fetch(req, { signal: AbortSignal.timeout(4000) });
    if (res.ok) { await c.put(key, res.clone()); return res; }
    return (await c.match(key, { ignoreVary: true })) ?? res;
  } catch (err) {
    const hit = await c.match(key, { ignoreVary: true });
    if (hit) return hit;
    throw err;
  }
}

async function image(req) {
  const c = await caches.open(IMAGES);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') {
    await c.put(req, res.clone());
    const keys = await c.keys();
    if (keys.length > 300) await c.delete(keys[0]);
  }
  return res;
}

self.addEventListener('fetch', (e) => {
  const { request: r } = e;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.hostname === 'i.ytimg.com') return e.respondWith(image(r));
  if (u.origin !== location.origin) return;
  if (r.mode === 'navigate') return e.respondWith(networkFirst(r, './'));
  if (u.pathname.endsWith('/packs/index.json') || u.pathname.endsWith('/picks.json')) return e.respondWith(networkFirst(r, u.pathname));
  if (u.pathname.includes('/packs/') && !u.pathname.endsWith('/sea.geojson')) return; // tải theo đoạn (Range) và quản lý ở src/lib/packs.ts
  e.respondWith(caches.match(r, { ignoreSearch: true, ignoreVary: true }).then((hit) => hit ?? fetch(r)));
});
