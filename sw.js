const SVARA_SW_CACHE = 'svara-shell-v20270102-polish2';
const SHELL_ASSETS = [
  './',
  './tailwind.css',
  './tokens.css',
  './styles.css',
  './motion.css',
  './motion.js',
  './catalog-data.js',
  './shortcuts.js',
  './ferrofluid.css',
  './ferrofluid.js',
  './redesign.css',
  './assets/redesign/ambient-sanctuary.svg',
  './assets/redesign/grain.svg',
  './pro-features.css',
  './pro-features.js',
  './beta-ai.js',
  './customize.css',
  './customize.js',
  './albums.js',
  './community-albums.js',
  './elastic-search.js',
  './smart-search.js',
  './party-mode.css',
  './party-mode.js',
  './favicon.png',
  './icon-192.png',
  './icon-512.png',
  './manifest.webmanifest'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SVARA_SW_CACHE).then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {})).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((k) => k !== SVARA_SW_CACHE).map((k) => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/admin.html') || url.pathname.includes('/admin')) return;

  // Network-first for HTML pages so maintenance gate & latest updates are always fresh
  if (req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('/')) {
    event.respondWith(
      fetch(req).then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(SVARA_SW_CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => caches.match(req).then((m) => m || caches.match('./')))
    );
    return;
  }

  // Stale-while-revalidate for static assets
  event.respondWith(
    caches.match(req).then((cached) => {
      const net = fetch(req).then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(SVARA_SW_CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => cached);
      return cached || net;
    })
  );
});
