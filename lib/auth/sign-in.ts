'use server'

/**
 * Signing in with an address and a password (FR-080, T112).
 *
 * A Server Action rather than a call from the browser, for two reasons. The
 * password never passes through application JavaScript, so a form that works
 * with scripting disabled is the same code path as one that does not. And the
 * session cookies are written on a real response here, which a Server
 * Component cannot do.
 *
 * There is no sign-up counterpart and there is not meant to be (FR-081).
 * Accounts are created in the Supabase dashboard and handed over; the README
 * says how.
 */

import { redirect } from 'next/navigation'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { safeRedirectTarget } from '@/lib/auth/redirect-target'
import { DEFAULT_TIME_ZONE } from '@/lib/review/store'

/**
 * One message for a wrong password, an unknown address and a disabled account
 * (FR-082). Which of the three it was is exactly what an attacker with a list
 * of addresses wants to know, and no learner needs to be told.
 */
const INVALID = 'That address and password do not match an account.'

const input = z.object({
  // Trimmed, because a password manager or a phone keyboard will add a space
  // to an address and nobody can see it.
  email: z.string().trim().min(1).max(320),
  // Not trimmed: the spaces are the learner's to choose.
  password: z.string().min(1).max(256),
  next: z.string().optional(),
})

export type SignInState = { error: string } | undefined

export async function signIn(_state: SignInState, form: FormData): Promise<SignInState> {
  const parsed = input.safeParse({
    email: form.get('email'),
    password: form.get('password'),
    next: form.get('next') ?? undefined,
  })

  // Refused before the authentication service is troubled at all.
  if (!parsed.success) {
    return { error: 'Enter your email address and your password.' }
  }

  const { supabase } = await createClient()
  const { data, error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  })

  if (error || !data.user) {
    return { error: INVALID }
  }

  // FR-083: the day boundary has to be defined from this learner's first page,
  // and `daily_activity` groups by the timezone on this row. Created here
  // rather than on first render because this is the one moment that happens
  // once per session and can write.
  //
  // `ignoreDuplicates` so returning does not overwrite a timezone the learner
  // has since chosen. A failure here is not worth refusing a sign-in over: the
  // session already exists, and every read of the timezone falls back to the
  // same default this row would have held.
  await supabase
    .from('learner_settings')
    .upsert(
      { learner_id: data.user.id, timezone: DEFAULT_TIME_ZONE },
      { onConflict: 'learner_id', ignoreDuplicates: true },
    )

  // Validated again here: the hidden field travelled through the browser, and
  // an open redirect is exactly what it would be used for.
  redirect(safeRedirectTarget(parsed.data.next ?? null))
}
