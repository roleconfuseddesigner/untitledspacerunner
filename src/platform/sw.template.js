// Saves every file on first load, then always serves the saved copy.
// The build fills in the two values below.
const VERSION = '__VERSION__';
const FILES = __FILES__;
const PREFIX = 'untitled-flight-';
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      // Other projects share this address, so only tidy our own files.
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      // Free flight, the demos and the harbour have their own pages. Every other address is the first game.
      const own = /\/(roam|demos|harbour)\/?(index\.html)?$/.exec(new URL(request.url).pathname), page = own ? `./${own[1]}/` : './';
      const saved = await cache.match(request.mode === 'navigate' ? page : request, { ignoreSearch: true, ignoreVary: true });
      return saved ?? fetch(request);
    }),
  );
});
