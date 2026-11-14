'use client'

/**
 * The browser Supabase client.
 *
 * The anon key is safe here because Row Level Security gates every table and
 * every view. There is deliberately no service-role key anywhere in this
 * application: RLS is the single enforcement point (quickstart.md, R10).
 */

import { createBrowserClient } from '@supabase/ssr'
import { supabaseAnonKey, supabaseUrl } from '@/lib/env'

export function createClient() {
  return createBrowserClient(supabaseUrl(), supabaseAnonKey())
}
