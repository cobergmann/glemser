import 'server-only'

/**
 * One embedded row, whatever shape PostgREST chose to return it in.
 *
 * `card_states` is keyed on (learner_id, card_id) since spec 022, so a card no
 * longer has at most one scheduling row as far as the schema is concerned and
 * an embed from `cards` comes back as an array. Row Level Security still means
 * at most one of those rows is the signed-in learner's, so the array is empty
 * or a single element — but the shape depends on what PostgREST infers about
 * the relationship, which is not something the application should be asserting
 * about in six places.
 */
export function embeddedOne<T>(value: T | readonly T[] | null | undefined): T | null {
  if (value == null) return null
  if (Array.isArray(value)) return (value[0] as T | undefined) ?? null
  return value as T
}
