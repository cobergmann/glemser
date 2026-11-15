/**
 * The app-shell service worker (R7, T047).
 *
 * It exists so the application installs to a home screen and opens without
 * browser chrome. It is emphatically NOT an offline mode, and the caching
 * rule is written as an allow-list to keep it that way:
 *
 *   only /_next/static/ is ever cached.
 *
 * Those files are content-hashed, immutable, and contain no learner data. A
 * deny-list would have been one forgotten pattern away from caching a page of
 * someone's cards, or an RSC payload, or an API response — and a cache is
 * per-origin, not per-session, so a stale authenticated page is a real
 * hazard rather than a theoretical one.
 *
 * Navigations always go to the network. Offline, they fall back to a page
 * that says so. That is the honest limitation the spec states: installed
 * never implies usable offline.
 *
 * There are deliberately no push or notification handlers. FR-045 forbids
 * reminders outright, and Next's own PWA guide is built around them.
 */

const VERSION = 'v1'
const SHELL = `glemser-shell-${VERSION}`
const STATIC = `glemser-static-${VERSION}`

/** Enough to render the offline page, and nothing that belongs to a learner. */
const SHELL_URLS = ['/offline', '/icon-192.png', '/apple-touch-icon.png']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((cache) => cache.addAll(SHELL_URLS))
      // A failed precache must not leave a half-installed worker in place.
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names.filter((name) => !name.endsWith(VERSION)).map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

function isImmutableAsset(url) {
  return url.origin === self.location.origin && url.pathname.startsWith('/_next/static/')
}

self.addEventListener('fetch', (event) => {
  const { request } = event

  // Never interfere with anything that changes state. A cached POST is not a
  // thing, and a replayed one would be worse.
  if (request.method !== 'GET') return

  const url = new URL(request.url)

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cached = await caches.match('/offline')
        return (
          cached ??
          new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } })
        )
      }),
    )
    return
  }

  if (!isImmutableAsset(url)) return

  event.respondWith(
    caches.match(request).then((hit) => {
      if (hit) return hit
      return fetch(request).then((response) => {
        // Only a good, same-origin response, and only then.
        if (response.ok && response.type === 'basic') {
          const copy = response.clone()
          caches.open(STATIC).then((cache) => cache.put(request, copy))
        }
        return response
      })
    }),
  )
})
