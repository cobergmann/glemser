/**
 * Is this a timezone the runtime knows?
 *
 * Deliberately not in lib/actions/setTimezone.ts: every export of a
 * `'use server'` module must be an async function, so a synchronous helper
 * living beside the action breaks the build rather than being tree-shaken.
 *
 * Asking Intl rather than matching a list, because the runtime's own zone
 * database is what will later be asked to format with this value — the one
 * authority that cannot be out of date relative to the code using it.
 */

export function isValidTimeZone(timeZone: string): boolean {
  if (timeZone.length === 0 || timeZone.length > 100) return false
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone })
    return true
  } catch {
    return false
  }
}
