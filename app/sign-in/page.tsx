import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getLearner } from '@/lib/auth/session'
import { safeRedirectTarget } from '@/lib/auth/redirect-target'
import { GoogleSignInButton } from './google-button'

export const metadata: Metadata = { title: 'Sign in · Glemser' }

/**
 * Google is the only way in (FR-034). There is deliberately no email/password
 * or magic-link form here, and the other providers are disabled at the
 * Supabase project too, so the rule holds at the service and not just in the
 * interface.
 */

const MESSAGES: Record<string, string> = {
  declined: 'Sign-in was cancelled. Nothing was saved.',
  missing_code: 'Google did not send a sign-in code back. Please try again.',
  exchange_failed: 'That sign-in link has already been used or has expired. Please try again.',
}

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>
}) {
  const { error, next } = await searchParams
  const target = safeRedirectTarget(next ?? null)

  // Already signed in: nothing to do here.
  if (await getLearner()) {
    redirect(target)
  }

  const message = error ? MESSAGES[error] : undefined

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-4">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Glemser</h1>
        <p className="text-sm opacity-70">Flashcards that work backwards from your exam date.</p>
      </div>

      {message && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {message}
        </p>
      )}

      <GoogleSignInButton next={target} />

      <p className="text-xs opacity-60">Your cards and progress are visible only to you.</p>
    </main>
  )
}
