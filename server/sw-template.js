const CACHE = 'smn-shell-__VERSION__';
const FILES = __ASSETS__;
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('smn-shell-') && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      ),
  );
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (
    request.mode === 'navigate' &&
    (url.pathname === '/' || /^\/r\/[A-HJ-NP-Z2-9]{8}$/.test(url.pathname))
  ) {
    event.respondWith(fetch(request).catch(() => caches.match('/index.html')));
  } else if (FILES.includes(url.pathname) && !url.search) {
    event.respondWith(caches.match(request).then((hit) => hit || fetch(request)));
  }
});
self.addEventListener('push', (event) => {
  const payload = event.data?.json();
  if (!payload || !/^[A-HJ-NP-Z2-9]{8}$/.test(payload.code)) return;
  event.waitUntil(
    self.registration.showNotification('Secret My Number', {
      body: payload.message,
      icon: '/card-192.png',
      tag: 'smn-' + payload.code,
      data: '/r/' + payload.code,
    }),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(event.notification.data));
});
