/* APEX Contábil & CRM APEX — Service Worker de Notificações Push em Segundo Plano */

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'APEX — Alerta do Sistema',
    body: 'Você recebeu uma nova atualização prioritária.',
    tag: 'apex-push-general',
    url: '/',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        ...payload,
        ...parsed,
      };
    } catch {
      const text = event.data.text();
      if (text) {
        payload.body = text;
      }
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      tag: payload.tag || 'apex-push-general',
      icon: '/favicon.ico',
      badge: '/favicon.ico',
      renotify: Boolean(payload.renotify),
      requireInteraction: Boolean(payload.requireInteraction),
      data: {
        url: payload.url || '/',
        category: payload.category || 'system',
        targetView: payload.targetView || null,
      },
    }),
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'APEX_SHOW_NOTIFICATION') return;

  const title = typeof data.title === 'string' && data.title.trim()
    ? data.title.trim()
    : 'APEX — Notificação';
  const options = {
    body: typeof data.body === 'string' ? data.body : '',
    tag: typeof data.tag === 'string' ? data.tag : 'apex-push-alert',
    icon: '/favicon.ico',
    badge: '/favicon.ico',
    renotify: Boolean(data.renotify),
    requireInteraction: Boolean(data.requireInteraction),
    data: {
      url: typeof data.url === 'string' ? data.url : '/',
      category: data.category || 'system',
      targetView: data.targetView || null,
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const notificationData = (event.notification && event.notification.data) || {};
  const targetUrl = notificationData.url || '/';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ('focus' in client) {
            client.postMessage({
              type: 'APEX_NOTIFICATION_CLICKED',
              category: notificationData.category || 'system',
              targetView: notificationData.targetView || null,
            });
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      }),
  );
});
