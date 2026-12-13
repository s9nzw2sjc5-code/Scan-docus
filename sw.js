// Guarda la app (nunca los documentos) para que abra sin conexión.
const C = 'papeles-v11';
const A = ['./', 'index.html', 'app.js', 'cifrado.js', 'escaneo.js', 'extraer.js', 'drive.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(A))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const copia = r.clone(); caches.open(C).then(c => c.put(e.request, copia)); } return r; }).catch(() => caches.match(e.request)));
});
