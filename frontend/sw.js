// Vite injects the version and public asset paths at build time.
const cacheName = 'krikbuzz-shell-' + '__VERSION__'
const shell = [
  '/', '/ball.svg', '/icon-192.png', '/icon-512.png', '/stadium.svg', '/manifest.webmanifest',
  ...JSON.parse('__ASSETS__'),
]

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(shell)))
})
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const stale = (await caches.keys()).filter(key => key.startsWith('krikbuzz-shell-') && key !== cacheName)
    await Promise.all(stale.map(key => caches.delete(key)))
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin ||
      url.pathname.startsWith('/api/') || request.headers.has('Authorization')) return
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match('/')))
  } else if (shell.includes(url.pathname)) {
    event.respondWith(caches.match(request).then(cached => cached || fetch(request)))
  }
})

self.addEventListener('push', event => {
  if (!event.data) return
  const { matchId, version, runs, wickets } = event.data.json()
  if (!/^(demo|[a-f0-9-]{36})$/i.test(matchId) || ![version, runs, wickets].every(Number.isInteger)) return
  event.waitUntil(self.registration.showNotification('Wicket! ' + runs + '/' + wickets, {
    body: (matchId === 'demo' ? 'Demo match' : 'Krikbuzz Live') + ' · Open the scorecard',
    icon: '/icon-192.png', badge: '/icon-192.png', tag: matchId + '-' + version, data: { matchId },
  }))
})
self.addEventListener('notificationclick', event => {
  event.notification.close()
  const matchId = event.notification.data?.matchId
  if (!/^(demo|[a-f0-9-]{36})$/i.test(matchId || '')) return
  const target = '/matches/' + matchId + '/scorecard'
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const sameOrigin = windows.filter(client => new URL(client.url).origin === self.location.origin)
    const active = sameOrigin.find(client => {
      const path = new URL(client.url).pathname
      return !path.startsWith('/login') && !path.startsWith('/signup')
    }) || sameOrigin[0]
    if (active) {
      if ('navigate' in active) {
        try { await active.navigate(target) } catch { /* Focus current window if navigation is disallowed. */ }
      }
      return active.focus()
    }
    return self.clients.openWindow(target)
  })())
})
