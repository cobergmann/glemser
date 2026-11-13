export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 px-4">
      <h1 className="text-2xl font-semibold tracking-tight">Glemser</h1>
      <p className="text-sm opacity-70">
        Phase 1 scaffold. The entry screen — due count, daily target and one-tap Study — arrives
        with T033.
      </p>
      <p className="text-sm opacity-70">
        Sign-in is not wired up yet; that is T015, and it needs the Supabase project and Google
        OAuth client first.
      </p>
    </main>
  )
}
