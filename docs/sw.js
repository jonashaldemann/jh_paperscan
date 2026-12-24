// Service Worker: legt die App offline ab, damit sie ohne Netz startet und
// nicht von GitHub Pages abhängt, sobald sie einmal geladen wurde.

const CACHE = 'jh-paperscan-v1';

/** Alles, was die App zum Starten braucht. Beim ersten Besuch einmalig geladen. */
const PRECACHE = [
  './',
  'index.html',
  'styles.css',
  'app.js',
  'imaging.js',
  'ocr.js',
  'pdfbuild.js',
  'share.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'vendor/tesseract/tesseract.min.js',
  'vendor/tesseract/worker.min.js',
  'vendor/jspdf.umd.min.js',
  'vendor/tesseract-core/tesseract-core-simd-lstm.wasm.js',
  'lang/deu.traineddata',
];

// Nicht vorgeladen, aber gecacht sobald sie einmal geholt wurden:
// die englischen Sprachdaten (4 MB) und der Kern ohne SIMD.

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Einzeln statt addAll: ein fehlendes Teil soll nicht die ganze
    // Installation scheitern lassen.
    await Promise.all(PRECACHE.map(async (path) => {
      try {
        const url = new URL(path, self.location).href;
        const response = await fetch(url, { cache: 'reload' });
        if (response.ok) await cache.put(url, response);
      } catch {
        // offline o. ä. – wird beim nächsten Abruf nachgeholt
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) return cached;

    try {
      const response = await fetch(request);
      // Erfolgreich geholte eigene Dateien mitnehmen – so landen auch die
      // englischen Sprachdaten nach der ersten Nutzung im Cache.
      if (response.ok && response.type === 'basic') {
        const cache = await caches.open(CACHE);
        cache.put(request, response.clone());
      }
      return response;
    } catch (error) {
      // Navigationsanfragen offline auf die Startseite zurückfallen lassen.
      if (request.mode === 'navigate') {
        const fallback = await caches.match(new URL('index.html', self.location).href);
        if (fallback) return fallback;
      }
      throw error;
    }
  })());
});
