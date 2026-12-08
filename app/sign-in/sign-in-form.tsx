'use client'

/**
 * The sign-in form (FR-080, T113).
 *
 * One form, two fields, no choice to make. It replaces the Google button, and
 * the reason is the whole of spec 022: a Google round-trip cannot be handed to
 * someone being introduced to the application, and an address and a password
 * can be written down and given to them.
 *
 * `action` is the Server Action itself, so this submits and signs in with
 * scripting disabled too — `useActionState` only adds the pending state and
 * the message. The password is never held in React state.
 */

import { useActionState } from 'react'
import { signIn, type SignInState } from '@/lib/auth/sign-in'

export function SignInForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(signIn, undefined)

  return (
    <form action={action} className="flex flex-col gap-4" data-testid="sign-in-form">
      <input type="hidden" name="next" value={next} />

      <div className="flex flex-col gap-1.5">
        <label htmlFor="email" className="text-sm font-medium">
          Email address
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          className="min-h-12 rounded-lg border border-black/15 px-3 text-base dark:border-white/20"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="password" className="text-sm font-medium">
          Password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="min-h-12 rounded-lg border border-black/15 px-3 text-base dark:border-white/20"
        />
      </div>

      {state?.error && (
        <p
          role="alert"
          data-testid="sign-in-error"
          className="text-sm text-red-700 dark:text-red-400"
        >
          {state.error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="min-h-12 rounded-lg border border-black/15 px-4 text-sm font-medium disabled:opacity-60 dark:border-white/20"
      >
        {pending ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  )
}
