# Contract: CSV Import

**Phase 1 output** | Satisfies FR-001 to FR-006

The import format is fixed and the application may not negotiate with it, with one exception:
`id` may be left to the application. Every weekly file contains only new cards.

## File

- UTF-8 encoded, comma-separated, RFC 4180 quoting. Fields containing commas, quotes or
  newlines are double-quoted; embedded quotes are doubled.
- First line is the header, matched exactly and case-sensitively. Either of two is accepted:

```csv
id,subject,chapter,question,answer
subject,chapter,question,answer
```

- Parsed with Papa Parse in header mode. Hand-rolled splitting is forbidden: the live deck
  contains quoted fields with commas in them.

## Columns

| Column     | Type    | Rules                                                                                                                                                                                                |
| ---------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`       | integer | Optional. Unique across all imports, for all time, and never reused. The permanent identity of the card. Derived from the card's content when the column is absent or the cell is blank — see below. |
| `subject`  | text    | Required. Created on first sight; matched thereafter by exact name per learner.                                                                                                                      |
| `chapter`  | text    | Required. Created on first sight within its subject.                                                                                                                                                 |
| `question` | text    | Required, non-blank after trimming. Markdown with inline code permitted.                                                                                                                             |
| `answer`   | text    | Required, non-blank after trimming. Markdown with inline code permitted.                                                                                                                             |

Validated with a Zod schema in `lib/import/parse.ts`. Unknown extra columns are ignored
rather than rejected, so an upstream addition does not break a Wednesday import.

## Derived ids

A file that carries its own `id` column keeps the strongest form of the identity guarantee and
is the preferred shape. Where `id` is absent or blank, `lib/import/derive-id.ts` derives it
from the card itself — FNV-1a over `subject`, `chapter`, `question` and `answer`, after
trimming, placed in a reserved range above `10^12` so a derived id can never collide with one
written by hand.

It is a derivation and not a counter because the import's idempotence (FR-003, SC-006) is
stated in terms of `id`. A running counter would give the same card a different id on every
import and duplicate the whole deck on the second one; the derivation makes the same four
fields produce the same id on any machine, in any order, forever.

The cost is that identity follows the text: editing a card's wording in an id-less file makes
it a new card on the next import. That is the honest reading of a file that declines to say
which card is which, and the import report says so rather than leaving the learner to discover
it — `derivedIds` on the report, shown on the upload screen.

## Whole-file rejection

The file is rejected entire, with nothing applied, when:

- the header does not match the fixed header exactly;
- the file is not valid CSV;
- the file is empty or contains only a header.

The learner is told which of these it was.

## Row-level outcomes

Each data row ends in exactly one outcome, counted and reported per FR-006:

| Outcome      | Condition                                                                                                                                                                            | Effect                                                                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **added**    | `id` not present for this learner, row valid                                                                                                                                         | Card created unseen, with an initial FSRS state from `scheduler.newCard()`. A `subjects` or `chapters` row is created if the name is new. |
| **skipped**  | `id` already present for this learner                                                                                                                                                | Nothing changes — not the card content, not its scheduling state, not its history.                                                        |
| **rejected** | `id` present but non-integer; `question` or `answer` blank; `subject` or `chapter` blank; duplicate `id` within the same file; in an id-less file, a row identical to an earlier one | Row not imported. Reported with its `id` (or line number, when there is no usable `id` to quote) and the reason.                          |

Re-importing a file therefore reports every row as skipped and changes nothing, which is
FR-003 and SC-006. This holds for an id-less file too, which is the whole point of deriving
ids rather than counting them off.

## Side effects

- One `import_batches` row per upload, holding filename, timestamp and the three counts,
  with the rejection reasons in `rejected`.
- A subject created by an import has a null `exam_date`, and the learner is prompted to set
  one (FR-021, User Story 2 scenario 4).
- Import never writes to `reviews` and never alters an existing `card_states` row.

## Example

From the current deck, a row whose answer contains commas inside quotes:

```csv
id,subject,chapter,question,answer
7,COMP0068 CA&OS,Number representation,"When does signed addition overflow?","Only when both operands have the same sign and the result has the opposite sign. A carry out of the top bit is NOT the signed overflow signal."
```

The same row in a file that leaves its ids to the application:

```csv
subject,chapter,question,answer
COMP0068 CA&OS,Number representation,"When does signed addition overflow?","Only when both operands have the same sign and the result has the opposite sign. A carry out of the top bit is NOT the signed overflow signal."
```
