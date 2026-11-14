/**
 * The OAuth callback. Google sends the learner back to Supabase, which sends
 * them here with a one-time code; exchanging it sets the session cookies.
 */

import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { safeRedirectTarget } from '@/lib/auth/redirect-target'

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const next = safeRedirectTarget(searchParams.get('next'))

  // Google reports a refusal (consent declined, for instance) on the redirect
  // rather than by failing the exchange, so handle it before the exchange.
  const oauthError = searchParams.get('error_description') ?? searchParams.get('error')
  if (oauthError) {
    return NextResponse.redirect(new URL('/sign-in?error=declined', origin))
  }

  if (!code) {
    return NextResponse.redirect(new URL('/sign-in?error=missing_code', origin))
  }

  const { supabase, pendingHeaders } = await createClient()
  const { error } = await supabase.auth.exchangeCodeForSession(code)

  if (error) {
    return NextResponse.redirect(new URL('/sign-in?error=exchange_failed', origin))
  }

  const response = NextResponse.redirect(new URL(next, origin))

  // Cookies written through `cookies()` are merged into this response by Next,
  // but the no-cache headers are ours to apply: a CDN that cached a response
  // carrying auth cookies would hand one learner's session to the next.
  for (const [name, value] of Object.entries(pendingHeaders)) {
    response.headers.set(name, value)
  }

  return response
}
