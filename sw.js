// Lasai service worker: caches the app shell so it opens offline.
// Health data is never cached here; it always comes from Firebase.
const CACHE = 'lasai-v4';
const SHELL = ['app.html', 'style.css', 'app.js', 'insights.js', 'recipes.js', 'voice.js', 'firebase.js', 'firebase-config.js', 'icon.svg', 'offline.html', 'manifest.json'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // Firebase and CDNs go straight to the network
  e.respondWith(
    fetch(e.request).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res; })
      .catch(() => caches.match(e.request).then((r) => r || (e.request.mode === 'navigate' ? caches.match('offline.html') : undefined)))
  );
});
