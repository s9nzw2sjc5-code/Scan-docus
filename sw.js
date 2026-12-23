// Guarda la app (nunca los documentos) para que abra sin conexión.
const C = 'papeles-v12';
const LECTOR = 'papeles-lector-1'; // lector de texto y de PDF (pesan mucho y no cambian: se bajan una sola vez). Subir el número si se cambian ocr/ o pdf/.
const A = ['./', 'index.html', 'app.js', 'cifrado.js', 'escaneo.js', 'extraer.js', 'drive.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(A.map(u => new Request(u, { cache: 'reload' }))))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C && x !== LECTOR).map(x => caches.delete(x))))); self.clients.claim(); });
const guardar = (nombre, peticion, r) => { if (r.ok) { const copia = r.clone(); caches.open(nombre).then(c => c.put(peticion, copia)).catch(() => {}); } return r; };
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  u.hash = ''; // nunca guardar lo que venga tras «#» (al volver de Google trae el permiso)
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (/\/(ocr|pdf)\//.test(u.pathname)) return e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(r => guardar(LECTOR, e.request, r))));
  // Primero la red (sin la caché del navegador, para no mezclar versiones); sin conexión, lo guardado.
  e.respondWith(fetch(u.href, { cache: 'no-cache' }).then(r => guardar(C, u.href, r)).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
