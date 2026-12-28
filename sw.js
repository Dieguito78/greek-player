// Change the number whenever any file below changes, or phones keep the old version.
const CACHE = 'greek-player-1';
const FILES = ['./', 'app.js', 'tracks.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];

self.addEventListener('install', event => event.waitUntil(
  caches.open(CACHE).then(cache => cache.addAll(FILES.map(file => new Request(file, { cache: 'reload' }))))));

// Only this app's old caches: other projects can share the same web address.
self.addEventListener('activate', event => event.waitUntil(
  caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith('greek-player-') && key !== CACHE).map(key => caches.delete(key))))));

self.addEventListener('fetch', event => event.respondWith(
  caches.open(CACHE)
    .then(cache => cache.match(event.request, { ignoreSearch: true }))
    .then(saved => saved ?? fetch(event.request))));
