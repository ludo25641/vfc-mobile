/* Mise en cache pour que la page fonctionne sans réseau après le premier chargement. */
const VERSION = 'vfc-direct-v27';
const FICHIERS = ['./', './index.html', './calc.js', './rapport.js', './mobilite.html', './mobilite.js', './seance.html', './seance.js', './seance_ui.js', './coherence_vue.js', './angles.js', './test-angles.html', './bibliotheque_rehab.json', './jspdf.min.js', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FICHIERS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request).then(r => { const copie = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copie)); return r; })
      .catch(() => caches.match(e.request).then(r => r || caches.match('./index.html')))
  );
});
