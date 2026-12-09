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
  dailyTarget: number // the day's whole load: reviewed today, still due, and each exam's share
  reviewedToday: number // scheduled reviews only; a drill is not progress towards the target
  streakDays: number
  streakCountsToday: boolean // false until a scheduled review lands today
  nextExam: { subject: string; examDate: string; daysLeft: number } | null
}
```

`streakCountsToday` was added at T054. A run that ended yesterday is real, and the day is not
over, so the figure is reported with a statement of whether today is in it — rather than
either claiming today or resetting before the day has finished.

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

_Amended 2026-12-09, spec 026._ True of `scheduled` and no longer true of `subject`, which
draws every unsuspended card in the subject regardless of `due` — so derivation offers the
subject from the top. A subject session stores its arrangement in `study_sessions`, written
by `POST /api/grades` with the grade it belongs to and read back when the subject is opened.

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

`SubjectReadiness` also carries `uncovered` — the unsuspended cards with no successful
scheduled review, which the daily target is built from — and `chapters` / `chaptersMastered`
(FR-044).

### `getChapterReadiness(subjectId): Promise<ChapterReadiness[]>`

Same shape per chapter, plus `mastered: boolean` (FR-044).

### `getForecast(): Promise<{ day: string; count: number }[]>`

Seven entries, review volume per upcoming day (FR-027).

### `getSessionSummary(request): Promise<SessionSummary>`

```ts
type SessionSummaryInput = {
  mode: SessionMode
  clientReviewIds: string[] // the grades this session gave
  before?: { subjectId: string; subject: string; confident: number }[]
}

type SessionSummary = {
  mode: SessionMode
  reviewed: number // grades of this session that are stored
  accuracy: number | null // share graded Good or Easy; null when nothing is stored
  subjectsTouched: string[]
  readinessDelta: { subject: string; confidentBefore: number; confidentAfter: number }[]
}
```

Revised at T056. This was `getSessionSummary(clientSessionId)`, which assumed a session id
stored against each review; adding one would have meant a column on the append-only history
and a wider `GradeEvent` on the hot path, for a screen shown once at the end.

`reviewed` and `accuracy` are read back from `reviews` by client review id, so a grade still
buffered or rejected is absent from the summary rather than counted in it — the session screen
reports those separately. `before` is the readiness the server rendered when the session
opened, carried through the page; the alternative, reconstructing each card's confidence from
its last review before the session, would re-derive the `card_confidence` view's rule in
TypeScript and the two definitions would drift. `readinessDelta` is empty for a drill, which
changes no schedule and so can claim no movement (FR-030).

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
  derivedIds: number
  newSubjectsNeedingExamDate: { subjectId: string; subject: string }[]
}
```

Rejects the whole file per [csv-import.md](./csv-import.md). `derivedIds` counts the added
cards whose `id` the application derived because the file carried none; it is zero for a file
that brought its own ids, and the upload screen states it when it is not.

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

A route handler because the result is a file to save: a download needs a real response with a
`Content-Disposition` header, which an action cannot give. Returns cards plus the complete
review history as JSON, with the CSV columns intact so the deck can be reconstructed (FR-038).

The file is `{ format, schemaVersion, exportedAt, timeZone, counts, subjects, cards,
unmatchedReviews }`. Each card opens with the five CSV columns — `id` (the CSV's own id, not
the uuid), `subject`, `chapter`, `question`, `answer` — then `suspended`, `flagged`,
`schedule` (null if the card has never been scheduled) and `reviews`, oldest first and drills
included. `counts` is computed from the arrays after shaping rather than from what the route
meant to write, and `unmatchedReviews` holds any review whose card is not in the file: the
reads are several queries rather than one snapshot, and a silently shorter history would be
the fifth principle inverted.

Attached as `glemser-export-<the learner's day>.json`, with `Cache-Control: no-store, private`
— this is the whole deck and nothing in between may keep a copy. Built in memory rather than
streamed; at the scale in the plan (under 2,000 cards, under 100,000 reviews) that is a file of
a few megabytes.

Signed out it answers 401 rather than redirecting, which is why `proxy.ts` leaves `/api/*`
alone. A redirect would be followed and the sign-in page saved as the export, with a 200 on it.

## Errors

| Condition                                       | Result                                                                                           |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Not signed in                                   | Pages and actions redirect to sign-in; a route handler answers 401. No partial write.            |
| `cardId` not owned by the learner               | RLS yields no row; operation fails with a not-found error and writes nothing.                    |
| Duplicate `clientReviewId`                      | Treated as success, reported under `alreadyApplied`.                                             |
| `reviewedAt` in the future by more than an hour | Clamped to server time and recorded as such; a wrong device clock must not corrupt the schedule. |
| Malformed CSV                                   | Whole-file rejection with the reason.                                                            |
