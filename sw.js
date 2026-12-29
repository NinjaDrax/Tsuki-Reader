// Tsuki Reader service worker: newest app files when online, cached copy when offline.
// Change VERSION every time you update the site, so phones show "New version ready".
const VERSION = 'tsuki-v1.2.0';
const ASSETS = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css', 'css/extra.css', 'css/picks.css',
  'js/app.js', 'js/db.js', 'js/docreader.js', 'js/formats.js', 'js/icons.js', 'js/importer.js', 'js/picks.js', 'js/reader.js', 'js/state.js', 'js/update.js', 'js/util.js',
  'vendor/jszip.min.js', 'vendor/libarchive.js', 'vendor/worker-bundle.js', 'vendor/libarchive.wasm',
  'vendor/pdf.min.mjs', 'vendor/pdf.worker.min.mjs', 'vendor/mammoth.browser.min.js', 'vendor/marked.min.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION)
    .then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
const save = (req, res) => {
  if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
  return res;
};
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('index.html')));
    return;
  }
  const cached = () => caches.match(req, { ignoreSearch: true });
  if (url.pathname.includes('/vendor/')) {
    e.respondWith(cached().then(hit => hit || fetch(req).then(r => save(req, r))));
  } else {
    e.respondWith(fetch(req, { cache: 'no-cache' }).then(r => save(req, r))
      .catch(() => cached().then(hit => hit || Response.error())));
  }
});
