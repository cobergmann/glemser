/**
 * The server Supabase client, for Server Components, Server Actions and route
 * handlers.
 *
 * A new client is created per request. `@supabase/ssr` delivers the no-cache
 * headers only with the first cookie write on a given client, so reusing one
 * across requests would leave later responses cacheable — and a cached
 * response carrying auth cookies can serve one user's session to another.
 */

import { cookies } from 'next/headers'
import { createServerClient } from '@supabase/ssr'
import { supabaseAnonKey, supabaseUrl } from '@/lib/env'

export type CookieWriteHeaders = Record<string, string>

export type ServerClientResult = {
  supabase: ReturnType<typeof createServerClient>
  /**
   * Cache headers `@supabase/ssr` asked us to set because auth cookies were
   * written. A route handler returning its own Response must copy these on to
   * it; see app/auth/sign-out/route.ts.
   */
  pendingHeaders: CookieWriteHeaders
}

export async function createClient(): Promise<ServerClientResult> {
  // Async since Next 15; awaiting it is required in Next 16.
  const cookieStore = await cookies()
  const pendingHeaders: CookieWriteHeaders = {}

  const supabase = createServerClient(supabaseUrl(), supabaseAnonKey(), {
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet, headers) {
        Object.assign(pendingHeaders, headers)
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options)
          }
        } catch {
          // Server Components may not write cookies. This is expected: the
          // session was already refreshed by the time rendering runs, so
          // dropping the write here is correct rather than merely tolerable.
        }
      },
    },
  })

  return { supabase, pendingHeaders }
}
