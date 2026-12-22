/* Veyra service worker — handles Web Push notifications. */
self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = { title: 'Veyra', body: 'You have a new notification.' };
  try {
    if (event.data) payload = { ...payload, ...event.data.json() };
  } catch (err) {
    // keep defaults
  }
  const data = payload.data || {};
  const options = {
    body: payload.body,
    icon: '/favicon.svg',
    badge: '/favicon.svg',
    tag: payload.tag || data.conversationId || 'veyra',
    renotify: true,
    data,
  };
  event.waitUntil(self.registration.showNotification(payload.title || 'Veyra', options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  let target = '/app/chats';
  if (data.kind === 'message' && data.conversationId) target = `/app/chats/${data.conversationId}`;
  else if (data.kind === 'friend_request' || data.kind === 'friend' || data.kind === 'invite') target = '/app/contacts';
  else if (data.kind === 'call' && data.conversationId) target = `/app/chats/${data.conversationId}`;
  else if (data.kind === 'report') target = '/admin';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.navigate(target).catch(() => {});
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
      return undefined;
    }),
  );
});
