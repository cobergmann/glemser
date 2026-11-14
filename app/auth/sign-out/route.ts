/**
 * Sign-out. POST only: a GET here could be triggered by any page that embeds
 * the URL as an image or link, signing the learner out without their asking.
 */

import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function POST(request: Request) {
  const { origin } = new URL(request.url)
  const { supabase, pendingHeaders } = await createClient()

  await supabase.auth.signOut()

  const response = NextResponse.redirect(new URL('/sign-in', origin))
  for (const [name, value] of Object.entries(pendingHeaders)) {
    response.headers.set(name, value)
  }
  return response
}
