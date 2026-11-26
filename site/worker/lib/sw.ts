// The service worker at /sw.js (lib/app.ts appFile) handles pushes and taps on notifications.
// It has no fetch handler, so it never caches pages or serves them offline. The script contains
// no user data and can be served publicly like the icons.
//
// Show every push, even an unreadable one, because Safari revokes permission for silent pushes.
// Send a receipt to POST /notifications/seen with the user's cookie. A test receipt verifies
// the device. Notify any open pages so they can refresh. A tap focuses the app and opens
// the linked page, falling back to Today for a link outside the site.

export const SW = `'use strict';
const PLAIN = /^\\/(?![\\/\\\\])[!-~]{0,1600}$/;
const TODAY = '/?via=push';
const where = (url) => (typeof url === 'string' && PLAIN.test(url) && url !== '/' ? url : TODAY);

self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (event) => { event.waitUntil(self.clients.claim()); });

self.addEventListener('push', (event) => {
  let m = null;
  try { m = event.data ? event.data.json() : null; } catch (e) { m = null; }
  const ok = !!m && typeof m === 'object' && typeof m.title === 'string' && typeof m.body === 'string';
  const id = ok && typeof m.id === 'string' ? m.id : null;
  event.waitUntil((async () => {
    await self.registration.showNotification(ok ? m.title : 'house: something new', {
      body: ok ? m.body : 'Open it.', data: { url: where(ok ? m.url : null) }, icon: '/icon-192.png',
    });
    if (!id) return;
    try {
      const sub = await self.registration.pushManager.getSubscription();
      if (sub) {
        await fetch('/notifications/seen', {
          method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id, endpoint: sub.endpoint }),
        });
      }
    } catch (e) { /* offline, or logged out: the push was shown, which is what matters */ }
    for (const page of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) page.postMessage({ seen: id });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data;
  const url = new URL(where(data && data.url), self.location.origin).href;
  event.waitUntil((async () => {
    const [page] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (page) {
      try { await page.focus(); } catch (e) { /* focused already */ }
      if (typeof page.navigate === 'function') {
        try { await page.navigate(url); return; } catch (e) { /* a page this worker does not control: open it instead */ }
      }
    }
    await self.clients.openWindow(url);
  })());
});
`;
