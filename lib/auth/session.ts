/**
 * The auth boundary.
 *
 * Next 16's own guidance is that a layout must not be the boundary: layouts do
 * not re-render on client-side navigation, so the session would go unchecked on
 * every route change, and a layout does not control whether its children run —
 * route segments are rendered by the router, so a layout that hides them does
 * not stop them executing or keep their data out of the RSC payload.
 *
 * So the check lives here, next to the data, and every page and action calls
 * `requireLearner()` before reading anything. `proxy.ts` only redirects
 * optimistically; it is not relied on for enforcement.
 */

import 'server-only'

import { cache } from 'react'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

export type Learner = {
  /** The learner's uuid — `auth.users.id`, and the `learner_id` in every table. */
  id: string
  email: string | null
}

/**
 * The signed-in learner, or null.
 *
 * `getClaims()` verifies the JWT rather than trusting it: with cookie storage
 * the session is attacker-supplied, so `getSession()` and the user object it
 * returns must not be trusted for identity. Memoised per render pass so a page
 * and its components share one verification.
 */
export const getLearner = cache(async (): Promise<Learner | null> => {
  const { supabase } = await createClient()
  const { data, error } = await supabase.auth.getClaims()

  if (error || !data?.claims?.sub) {
    return null
  }

  const claims = data.claims
  return {
    id: claims.sub,
    email: typeof claims.email === 'string' ? claims.email : null,
  }
})

/**
 * The signed-in learner, or a redirect to sign-in. Call this before reading
 * learner data in any page, server action or route handler.
 */
export async function requireLearner(): Promise<Learner> {
  const learner = await getLearner()
  if (!learner) {
    redirect('/sign-in')
  }
  return learner
}
