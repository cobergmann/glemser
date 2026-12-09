import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getLearner } from '@/lib/auth/session'
import { safeRedirectTarget } from '@/lib/auth/redirect-target'
import { SignInForm } from './sign-in-form'

export const metadata: Metadata = { title: 'Sign in · Glemser' }

/**
 * An address and a password are the only way in (FR-080). There is no sign-up
 * form and no password reset, and neither is an omission: accounts are created
 * in the Supabase dashboard and handed over, which is what spec 022 asks for
 * and what the README documents.
 *
 * Google used to be the only way in. It was removed rather than kept alongside
 * — a second button is a choice to make on a screen whose whole job is to be
 * one submission long, and the accounts it created sign in here unchanged.
 */

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>
}) {
  const { next } = await searchParams
  const target = safeRedirectTarget(next ?? null)

  // Already signed in: nothing to do here.
  if (await getLearner()) {
    redirect(target)
  }

  return (
    <main className="mx-auto flex w-full grow max-w-sm flex-col justify-center gap-6 px-4 py-10">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Glemser</h1>
        <p className="text-sm opacity-70">Flashcards that work backwards from your exam date.</p>
      </div>

      <SignInForm next={target} />

      <p className="text-xs opacity-60">
        Everyone here studies the same deck. Your schedule, your history and how far through you are
        belong to your account alone. Accounts are set up by hand — ask for one, or for a new
        password, rather than looking for a form.
      </p>
    </main>
  )
}
