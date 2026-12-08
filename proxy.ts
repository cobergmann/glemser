/**
 * Proxy — `middleware.ts` renamed in Next 16, with the export renamed to
 * `proxy`.
 *
 * Two jobs, neither of them enforcement:
 *
 * 1. Refresh the Supabase session cookies. A Server Component cannot write
 *    cookies, so a token refreshed during rendering would be dropped; doing it
 *    here means the refreshed pair is set on a real response.
 * 2. Redirect signed-out *page* requests to /sign-in before a page renders.
 *    This is an optimistic check only — Next's guidance is explicit that proxy "should not
 *    be used as a full session management or authorization solution" — so the
 *    boundary that actually matters is `requireLearner()` in lib/auth/session.ts,
 *    next to the data. This only saves a render.
 */

import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { supabaseAnonKey, supabaseUrl } from '@/lib/env'
import { safeRedirectTarget } from '@/lib/auth/redirect-target'

/** Paths reachable without a session. */
const PUBLIC_PATHS = [
  '/sign-in',
  // Sign-out only. There is no OAuth callback any more: the password grant
  // runs in a Server Action on /sign-in and never leaves the origin.
  '/auth/sign-out',
  // The service worker precaches this at install time, before anyone has
  // signed in. Redirected, it would cache the sign-in page as the offline
  // fallback and show that to a signed-in learner in a tunnel.
  '/offline',
]

function isPublic(pathname: string): boolean {
  return PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))
}

/**
 * Route handlers answer for themselves.
 *
 * A redirect is the right answer for a page and the wrong one for a request
 * that wants data: `GET /api/export` signed out would hand back the sign-in
 * page with a 200, and the browser would save that as the learner's export.
 * Each handler calls `getLearner()` and returns 401, so nothing is left
 * unguarded by skipping the redirect here — the session is still refreshed.
 */
function isRouteHandler(pathname: string): boolean {
  return pathname === '/api' || pathname.startsWith('/api/')
}

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabase = createServerClient(supabaseUrl(), supabaseAnonKey(), {
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value)
        }
        response = NextResponse.next({ request })
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options)
        }
        // A response that sets auth cookies must not be cached by a CDN.
        for (const [name, value] of Object.entries(headers)) {
          response.headers.set(name, value)
        }
      },
    },
  })

  // getClaims() verifies the JWT and refreshes the session first if it is
  // about to expire, which is the refresh this function exists for. The
  // cookies it writes land on `response` through setAll above.
  const { data } = await supabase.auth.getClaims()
  const signedIn = Boolean(data?.claims?.sub)

  const { pathname, search } = request.nextUrl

  if (!signedIn && !isPublic(pathname) && !isRouteHandler(pathname)) {
    const url = request.nextUrl.clone()
    url.pathname = '/sign-in'
    url.search = ''
    const target = safeRedirectTarget(`${pathname}${search}`)
    if (target !== '/') {
      url.searchParams.set('next', target)
    }
    return NextResponse.redirect(url)
  }

  return response
}

export const config = {
  // Everything except static assets. Next's auth guidance recommends running
  // on all routes so the session refresh is not missed.
  // sw.js and the manifest are named explicitly: neither ends in an image
  // extension, so without this the worker cannot even be fetched while
  // signed out and the browser never offers to install the application.
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
}
