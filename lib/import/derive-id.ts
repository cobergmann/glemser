/**
 * Giving a card an identity when its file does not.
 *
 * `id` is the card's permanent identity, and the whole of the import's
 * idempotence rests on it (FR-002, FR-003): a second import of the same file
 * must skip every row rather than add it twice. A file without an `id` column
 * still has to get that guarantee, so the id is *derived from the card itself*
 * rather than counted off. The same four fields always produce the same number,
 * on any machine, in any order, forever — which is exactly the property a
 * running counter does not have.
 *
 * The consequence is worth stating plainly, because it is a real one: editing a
 * card's text in the source file changes its identity, so the next import adds
 * a new card instead of recognising the old one. That is the honest reading of
 * a file that declines to say which card is which. A file that carries its own
 * `id` column keeps the stronger guarantee and is always preferred.
 *
 * FNV-1a over the UTF-8 bytes, not a cryptographic hash: this is an identity,
 * not a defence, and `node:crypto` is not available everywhere this parses.
 */

const FNV_OFFSET_BASIS = 14695981039346656037n
const FNV_PRIME = 1099511628211n
const SIXTY_FOUR_BITS = (1n << 64n) - 1n

/**
 * Derived ids start high, above anything a hand-maintained file would ever
 * reach, so a derived id can never collide with an `id` someone wrote by hand.
 */
export const DERIVED_ID_BASE = 1_000_000_000_000n

/**
 * The width of the derived range. `DERIVED_ID_BASE + DERIVED_ID_SPAN` stays
 * under `Number.MAX_SAFE_INTEGER`, so the id survives the trip through JSON and
 * `bigint` in Postgres without losing a digit. At this width a deck of ten
 * thousand cards has a collision chance of roughly one in twenty million.
 */
export const DERIVED_ID_SPAN = 1_000_000_000_000_000n

/** The fields that make a card the card it is. */
export type CardIdentity = {
  subject: string
  chapter: string
  question: string
  answer: string
}

/**
 * NUL cannot appear in a CSV field, so it cannot be smuggled into a value to
 * make two different cards hash alike.
 */
function canonical(card: CardIdentity): string {
  return [card.subject, card.chapter, card.question, card.answer].join('\u0000')
}

function fnv1a64(text: string): bigint {
  const bytes = new TextEncoder().encode(text)
  let hash = FNV_OFFSET_BASIS
  for (const byte of bytes) {
    hash ^= BigInt(byte)
    hash = (hash * FNV_PRIME) & SIXTY_FOUR_BITS
  }
  return hash
}

/**
 * The id a card gets when its file gives none. Pure, stable, and a safe integer.
 *
 * Takes the already-trimmed values, so that leading whitespace in the file
 * cannot change a card's identity.
 */
export function deriveExternalId(card: CardIdentity): number {
  return Number(DERIVED_ID_BASE + (fnv1a64(canonical(card)) % DERIVED_ID_SPAN))
}

/** True for an id this application minted rather than read from a file. */
export function isDerivedExternalId(id: number): boolean {
  return id >= Number(DERIVED_ID_BASE) && id < Number(DERIVED_ID_BASE + DERIVED_ID_SPAN)
}
