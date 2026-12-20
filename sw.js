/**
 * GarryFit AI — Offline-First Service Worker
 * - Precaches the full app shell so every tab, Demo Mode, Manual Count,
 *   Temp Profiles, Reports, and Day-Wise Log work 100% offline.
 * - Runtime-caches MediaPipe WASM & pose model files so once downloaded
 *   (automatically on first camera use or via "Prepare Offline AI"),
 *   live AI webcam tracking also works completely offline.
 */

const CACHE_NAME = 'garryfit-ai-v42';
const MODEL_CACHE = 'garryfit-ai-model-v2';

const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './styles.css?v=42',
  './manifest.webmanifest',
  './version.json',
  './icons/icon.svg',
  './icons/icon-maskable.svg',
  './icons/logo-full.svg',
  './js/app.js',
  './js/app.js?v=42',
  './js/android.js',
  './js/sound.js',
  './js/features.js',
  './js/exercises.js',
  './js/pose.js',
  './js/counter.js',
  './js/storage.js',
  './js/report.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key !== MODEL_CACHE)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Cache MediaPipe WASM & pose model files for offline AI tracking
  const isModelAsset =
    url.hostname.includes('jsdelivr.net') ||
    url.hostname.includes('storage.googleapis.com');

  if (isModelAsset) {
    event.respondWith(
      caches.open(MODEL_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const fresh = await fetch(req);
          if (fresh && (fresh.ok || fresh.type === 'opaque')) {
            cache.put(req, fresh.clone());
          }
          return fresh;
        } catch (err) {
          return cached || Promise.reject(err);
        }
      })
    );
    return;
  }

  // Navigation: Stale-While-Revalidate so Android opens INSTANTLY from cache
  // and silently refreshes index.html in the background for Live-Sync updates.
  if (req.mode === 'navigate') {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match('./index.html');
        const networkFetch = fetch(req)
          .then((res) => {
            if (res && res.ok) cache.put('./index.html', res.clone());
            return res;
          })
          .catch(() => null);
        return cached || (await networkFetch) || caches.match('./index.html');
      })
    );
    return;
  }

  // Always check network first for version.json so update checker stays accurate
  if (url.pathname.endsWith('/version.json')) {
    event.respondWith(fetch(req).catch(() => caches.match(req)));
    return;
  }

  // Same-origin app shell: instant Stale-While-Revalidate (~10ms loads on Android!)
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        const networkFetch = fetch(req)
          .then((res) => {
            if (res && res.ok) cache.put(req, res.clone());
            return res;
          })
          .catch(() => null);
        return cached || (await networkFetch) || caches.match('./index.html');
      })
    );
  }
});
