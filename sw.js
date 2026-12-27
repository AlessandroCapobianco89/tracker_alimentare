// Cache-first: l'app funziona offline. Cambiare VERSION a ogni rilascio per forzare l'aggiornamento.
const VERSION = 'tracker-v2.6';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'nl.js', 'inbox.js', 'i18n.js', 'analysis.js', 'chart.umd.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});
