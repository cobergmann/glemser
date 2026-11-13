# Contract: Server Actions and Route Handlers

**Phase 1 output** | **Date**: 2026-11-13

Mutations are Next.js Server Actions in `lib/actions/`. Two operations are route handlers
instead, each for a stated reason. Every operation runs as the signed-in learner; the
database enforces ownership through RLS, so no operation takes a learner id.

## Shared types

```ts
type Grade = 1 | 2 | 3 | 4 // Again, Hard, Good, Easy — ts-fsrs Rating
type SessionMode = 'scheduled' | 'drill'

type QueuedCard = {
  cardId: string
  subject: string
  chapter: string
  question: string
  answer: string
  flagged: boolean
  dueAt: string | null // null for a card never scheduled
}

type GradeEvent = {
  clientReviewId: string // UUID minted on the device
  cardId: string
  grade: Grade
  mode: SessionMode
  reviewedAt: string // ISO 8601, from the device clock
}
```

## Reading

### `getEntryState(): Promise<EntryState>`

Backs the entry screen (FR-028) and the motivation layer (FR-040, FR-042).

```ts
type EntryState = {
  dueCount: number
  dailyTarget: number
  reviewedToday: number
  streakDays: number
  nextExam: { subject: string; examDate: string; daysLeft: number } | null
}
```

### `getSessionQueue(input): Promise<QueuedCard[]>`

One request returns the whole queue, so advancing between cards never waits on the network.

```ts
type SessionQueueInput =
  | { mode: 'scheduled'; limit?: number }
  | { mode: 'drill'; subjectId: string; chapterId?: string; notConfidentOnly?: boolean }
```

- `scheduled`: cards with `due <= end of today`, excluding suspended, ordered per FR-016 and
  FR-017 — subject with the nearest future exam first, then subjects without an exam date,
  then subjects whose exam has passed; within a subject, lapsed, then longest overdue, then
  unseen.
- `drill`: every unsuspended card in scope regardless of due date (FR-029).

Session resume (FR-032) needs no stored session: because the queue is derived from `due` on
every call, a card already graded has moved out of today's window and a card graded Again has
a due time minutes away, so reopening the app offers exactly the cards still outstanding.

### `getReadiness(): Promise<SubjectReadiness[]>`

```ts
type SubjectReadiness = {
  subjectId: string
  subject: string
  examDate: string | null
  daysLeft: number | null
  total: number
  confident: number
  covered: number
  requiredPace: number | null // null when no exam date
  shortfall: boolean // requiredPace exceeds the practical ceiling
}
```

### `getChapterReadiness(subjectId): Promise<ChapterReadiness[]>`

Same shape per chapter, plus `mastered: boolean` (FR-044).

### `getForecast(): Promise<{ day: string; count: number }[]>`

Seven entries, review volume per upcoming day (FR-027).

### `getSessionSummary(clientSessionId): Promise<SessionSummary>`

```ts
type SessionSummary = {
  mode: SessionMode
  reviewed: number
  accuracy: number // share graded Good or Easy
  subjectsTouched: string[]
  readinessDelta: { subject: string; confidentBefore: number; confidentAfter: number }[]
}
```

## Writing

### `submitGrade(event: GradeEvent): Promise<GradeResult>`

The hot path. Persists one grading event and, for `mode: 'scheduled'`, advances the card.

```ts
type GradeResult = {
  cardId: string
  nextDueAt: string // ISO 8601
  scheduledDays: number
  clamped: boolean // the exam date shortened this interval
  repeatInSession: boolean // true when grade === 1 (FR-018)
}
```

Behaviour:

1. Load `card_states.fsrs_card` and the card's subject exam date.
2. Build the scheduler for that subject with `maximumInterval = max(1, daysUntilExam)`; omit
   the option when the subject has no exam date or its exam has passed (FR-015, FR-020).
3. `scheduler.review({ card, grade, now })`.
4. For `mode: 'scheduled'`, write the new `fsrs_card`, `due`, `scheduled_days`, `reps`,
   `lapses`, `last_grade`, `last_review` and `clamped`; for `mode: 'drill'`, write nothing to
   `card_states` (FR-030).
5. Insert the `reviews` row in the same transaction.

Idempotent: a repeated `clientReviewId` returns the stored result without reapplying it.

### `POST /api/grades`

A route handler rather than a Server Action because the grade buffer flushes with
`navigator.sendBeacon` or a `keepalive` fetch when the connection returns or the page is
being unloaded, neither of which can invoke a Server Action.

```ts
// request
{ events: GradeEvent[] }              // at most one session's worth
// response
{ applied: string[]; alreadyApplied: string[]; failed: { clientReviewId: string; reason: string }[] }
```

Events are applied in `reviewedAt` order. A failure of one event does not roll back the
others.

### `importCsv(form: FormData): Promise<ImportReport>`

```ts
type ImportReport = {
  batchId: string
  filename: string
  added: number
  skipped: number
  rejected: { id: string | null; line: number; reason: string }[]
  newSubjectsNeedingExamDate: { subjectId: string; subject: string }[]
}
```

Rejects the whole file per [csv-import.md](./csv-import.md).

### `setExamDate(subjectId, examDate: string | null): Promise<void>`

Setting or clearing an exam date changes future scheduling only. Existing `card_states.due`
values are left as they are: a past clamp is history, and recomputing it would rewrite
decisions FSRS already made on evidence. Shortening an exam date therefore tightens cards as
they come up for review, not retroactively.

### `setCardFlags(cardId, { suspended?, flagged? }): Promise<void>`

FR-008. Suspended cards leave the due queue but still count as not confident in readiness
figures.

### `setTimezone(timezone: string): Promise<void>`

IANA name. Redefines the day boundary for due dates, streak and target (FR-039).

### `GET /api/export`

A route handler because it streams a file download. Returns cards plus the complete review
history as JSON, with the CSV columns intact so the deck can be reconstructed (FR-038).

## Errors

| Condition                                       | Result                                                                                           |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Not signed in                                   | Redirect to sign-in; no partial write.                                                           |
| `cardId` not owned by the learner               | RLS yields no row; operation fails with a not-found error and writes nothing.                    |
| Duplicate `clientReviewId`                      | Treated as success, reported under `alreadyApplied`.                                             |
| `reviewedAt` in the future by more than an hour | Clamped to server time and recorded as such; a wrong device clock must not corrupt the schedule. |
| Malformed CSV                                   | Whole-file rejection with the reason.                                                            |
