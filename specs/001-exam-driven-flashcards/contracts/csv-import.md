# Contract: CSV Import

**Phase 1 output** | Satisfies FR-001 to FR-006

The import format is fixed and the application may not negotiate with it. Every weekly file
contains only new cards.

## File

- UTF-8 encoded, comma-separated, RFC 4180 quoting. Fields containing commas, quotes or
  newlines are double-quoted; embedded quotes are doubled.
- First line is the header, matched exactly and case-sensitively:

```csv
id,subject,chapter,question,answer
```

- Parsed with Papa Parse in header mode. Hand-rolled splitting is forbidden: the live deck
  contains quoted fields with commas in them.

## Columns

| Column     | Type    | Rules                                                                                                    |
| ---------- | ------- | -------------------------------------------------------------------------------------------------------- |
| `id`       | integer | Required. Unique across all imports, for all time, and never reused. The permanent identity of the card. |
| `subject`  | text    | Required. Created on first sight; matched thereafter by exact name per learner.                          |
| `chapter`  | text    | Required. Created on first sight within its subject.                                                     |
| `question` | text    | Required, non-blank after trimming. Markdown with inline code permitted.                                 |
| `answer`   | text    | Required, non-blank after trimming. Markdown with inline code permitted.                                 |

Validated with a Zod schema in `lib/import/parse.ts`. Unknown extra columns are ignored
rather than rejected, so an upstream addition does not break a Wednesday import.

## Whole-file rejection

The file is rejected entire, with nothing applied, when:

- the header does not match the fixed header exactly;
- the file is not valid CSV;
- the file is empty or contains only a header.

The learner is told which of these it was.

## Row-level outcomes

Each data row ends in exactly one outcome, counted and reported per FR-006:

| Outcome      | Condition                                                                                                                    | Effect                                                                                                                                    |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **added**    | `id` not present for this learner, row valid                                                                                 | Card created unseen, with an initial FSRS state from `scheduler.newCard()`. A `subjects` or `chapters` row is created if the name is new. |
| **skipped**  | `id` already present for this learner                                                                                        | Nothing changes — not the card content, not its scheduling state, not its history.                                                        |
| **rejected** | `id` missing or non-integer; `question` or `answer` blank; `subject` or `chapter` blank; duplicate `id` within the same file | Row not imported. Reported with its `id` (or line number, when the `id` itself is unusable) and the reason.                               |

Re-importing a file therefore reports every row as skipped and changes nothing, which is
FR-003 and SC-006.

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
