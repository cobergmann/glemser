/**
 * Proxy — `middleware.ts` renamed in Next 16, with the export renamed to
 * `proxy`.
 *
 * Two jobs, neither of them enforcement:
 *
 * 1. Refresh the Supabase session cookies. A Server Component cannot write
 *    cookies, so a token refreshed during rendering would be dropped; doing it
 *    here means the refreshed pair is set on a real response.
 * 2. Redirect signed-out requests to /sign-in before a page renders. This is an
 *    optimistic check only — Next's guidance is explicit that proxy "should not
 *    be used as a full session management or authorization solution" — so the
 *    boundary that actually matters is `requireLearner()` in lib/auth/session.ts,
 *    next to the data. This only saves a render.
 */

import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { supabaseAnonKey, supabaseUrl } from '@/lib/env'
import { safeRedirectTarget } from '@/lib/auth/redirect-target'

/** Paths reachable without a session. */
const PUBLIC_PATHS = ['/sign-in', '/auth/callback', '/auth/sign-out']

function isPublic(pathname: string): boolean {
  return PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))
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

  if (!signedIn && !isPublic(pathname)) {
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
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
}
