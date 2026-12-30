const CACHE_NAME = 'daily-cuisine-v2';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './default-data.json',
  './src/constants.js',
  './src/utils.js',
  './src/diet.js',
  './src/nutrition.js',
  './src/recipes.js',
  './src/shopping.js',
  './src/prompts.js',
  './src/state.js',
  './src/sync.js',
  './src/timers.js',
  './src/panels.js',
  './src/main.js',
  './src/views/today.js',
  './src/views/week.js',
  './src/views/recipes.js',
  './src/views/shop.js',
  './src/views/profile.js',
  './src/views/tv.js',
  './src/views/cook.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.hostname === 'api.github.com') return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => undefined);
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
  );
});
