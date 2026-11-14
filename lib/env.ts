/**
 * Required environment variables, read through one place so a missing value
 * fails loudly at the point of use rather than becoming `undefined` deep
 * inside a client.
 */

export function requireEnv(name: string, value: string | undefined): string {
  if (!value || value.length === 0) {
    throw new Error(
      `Missing ${name}. Copy .env.example to .env.local and fill it in; see README.md.`,
    )
  }
  return value
}

export function supabaseUrl(): string {
  return requireEnv('NEXT_PUBLIC_SUPABASE_URL', process.env.NEXT_PUBLIC_SUPABASE_URL)
}

export function supabaseAnonKey(): string {
  return requireEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
}

export function siteUrl(): string {
  return requireEnv('NEXT_PUBLIC_SITE_URL', process.env.NEXT_PUBLIC_SITE_URL)
}
