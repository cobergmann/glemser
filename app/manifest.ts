import type { MetadataRoute } from 'next'

/**
 * The web app manifest (FR-037, T047).
 *
 * `display: standalone` is the point of it: a session started on a phone
 * should not spend a third of a small screen on browser chrome.
 *
 * `start_url` is the entry screen, not /study. Opening straight into a card
 * would skip the due count, which is the one thing that tells the learner
 * whether a session is worth starting.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Glemser',
    short_name: 'Glemser',
    description: 'Exam-driven spaced repetition flashcards',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#0a0a0a',
    theme_color: '#0a0a0a',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      // Kept inside the central 80%, or a launcher crops it to its own shape.
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
