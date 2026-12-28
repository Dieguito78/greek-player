// Change the number whenever any file below changes, or phones keep the old version.
const CACHE = 'greek-player-7';
const FILES = ['./', 'learn.js', 'exercises.js', 'store.js', 'player.html', 'app.js', 'tracks.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];

self.addEventListener('install', event => {
  self.skipWaiting(); // don't make the phone close and reopen the app to get an update
  event.waitUntil(
    caches.open(CACHE).then(cache => cache.addAll(FILES.map(file => new Request(file, { cache: 'reload' })))));
});

self.addEventListener('activate', event => event.waitUntil((async () => {
  // Only this app's old caches: other projects can share the same web address.
  const old = (await caches.keys()).filter(key => key.startsWith('greek-player-') && key !== CACHE);
  await Promise.all(old.map(key => caches.delete(key)));
  await self.clients.claim();
  if (!old.length) return;
  // An open page is still the old version, so reload it.
  for (const page of await self.clients.matchAll({ type: 'window' })) page.navigate(page.url).catch(() => {});
})()));

self.addEventListener('fetch', event => event.respondWith(
  caches.open(CACHE)
    .then(cache => cache.match(event.request, { ignoreSearch: true }))
    .then(saved => saved ?? fetch(event.request))));
