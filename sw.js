/**
 * GarryFit AI — Offline-First Service Worker
 * - Precaches the full app shell so every tab, Demo Mode, Manual Count,
 *   Temp Profiles, Reports, and Day-Wise Log work 100% offline.
 * - Runtime-caches MediaPipe WASM & pose model files so once downloaded
 *   (automatically on first camera use or via "Prepare Offline AI"),
 *   live AI webcam tracking also works completely offline.
 */

const CACHE_NAME = 'garryfit-ai-v39';
const MODEL_CACHE = 'garryfit-ai-model-v2';

const APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './styles.css?v=39',
  './manifest.webmanifest',
  './version.json',
  './icons/icon.svg',
  './icons/icon-maskable.svg',
  './icons/logo-full.svg',
  './js/app.js',
  './js/app.js?v=39',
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

  // Offline-safe navigation fallback (network-first so mobile always gets latest updates!)
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', res.clone()));
          }
          return res;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Same-origin app shell: network-first when online (prevents stale CSS/logo mismatch),
  // instant cache fallback when offline
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            caches.open(CACHE_NAME).then((cache) => cache.put(req, res.clone()));
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
    );
  }
});
