'use client'

/**
 * Registers the app-shell service worker (T047).
 *
 * After load rather than during it: registration competes with the first
 * render for bandwidth otherwise, and nothing on the first visit depends on
 * the worker existing. A failure is swallowed — an unsupported browser or a
 * blocked registration costs the learner the install, not the application.
 */

import { useEffect } from 'react'

export function RegisterServiceWorker() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return

    const register = () => {
      void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {})
    }

    if (document.readyState === 'complete') {
      register()
      return
    }

    window.addEventListener('load', register, { once: true })
    return () => window.removeEventListener('load', register)
  }, [])

  return null
}
