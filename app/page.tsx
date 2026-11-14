import { requireLearner } from '@/lib/auth/session'

export default async function Home() {
  // The auth boundary. Every page that reads learner data calls this, rather
  // than relying on the layout or on proxy.ts.
  const learner = await requireLearner()

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 px-4">
      <h1 className="text-2xl font-semibold tracking-tight">Glemser</h1>
      <p className="text-sm opacity-70">
        Signed in{learner.email ? ` as ${learner.email}` : ''}. The entry screen — due count, daily
        target and one-tap Study — arrives with T033.
      </p>
      <form action="/auth/sign-out" method="post">
        <button
          type="submit"
          className="min-h-12 rounded-lg border border-black/15 px-4 text-sm font-medium dark:border-white/20"
        >
          Sign out
        </button>
      </form>
    </main>
  )
}
