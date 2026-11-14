/**
 * Where to send the learner after sign-in.
 *
 * The value arrives in a query string, so it is attacker-controlled: without
 * this check `?next=https://evil.example` would turn our own callback into an
 * open redirect that looks like it came from us. Only same-site absolute paths
 * are allowed through.
 */

export function safeRedirectTarget(next: string | null): string {
  if (!next) return '/'

  // Must be a path on this site. `//host` and `/\host` are protocol-relative
  // URLs that browsers treat as absolute, so a single leading slash is not
  // enough on its own.
  if (!next.startsWith('/')) return '/'
  if (next.startsWith('//') || next.startsWith('/\\')) return '/'

  return next
}
