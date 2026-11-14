'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'

export function GoogleSignInButton({ next }: { next: string }) {
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)

  async function signIn() {
    setPending(true)
    setFailed(false)

    const supabase = createClient()
    const callback = new URL('/auth/callback', window.location.origin)
    if (next !== '/') {
      callback.searchParams.set('next', next)
    }

    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: callback.toString() },
    })

    // On success the browser is already navigating to Google, so this only
    // runs when the redirect never started.
    if (error) {
      setPending(false)
      setFailed(true)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={signIn}
        disabled={pending}
        className="min-h-12 rounded-lg border border-black/15 px-4 text-sm font-medium disabled:opacity-60 dark:border-white/20"
      >
        {pending ? 'Opening Google…' : 'Continue with Google'}
      </button>
      {failed && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          Could not reach Google. Check your connection and try again.
        </p>
      )}
    </div>
  )
}
