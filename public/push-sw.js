// Rest alert: the server sends an empty push when a rest timer ends.
self.addEventListener('push', (event) => {
  event.waitUntil(
    self.registration.showNotification('Rest is over', {
      body: 'Time for your next set.',
      tag: 'repwell-rest',
      icon: 'icon-192.png',
      badge: 'icon-192.png'
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) if ('focus' in c) return c.focus();
      return self.clients.openWindow ? self.clients.openWindow('./') : undefined;
    })
  );
});
