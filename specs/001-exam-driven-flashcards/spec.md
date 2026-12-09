# Feature Specification: Exam-Driven Flashcards

**Feature Branch**: `001-exam-driven-flashcards`

**Created**: 2026-11-13

**Status**: Draft

**Input**: User description: "An application to manage flashcards. New flashcards are
uploaded as CSV; the input format is fixed. They are taught by spaced repetition. The
application is simple and fulfils all the jobs a physical stack of flashcards fulfils:
visual feedback on how many cards the learner is confident with and how many still lie
ahead, simple feedback like 'know' / 'didn't know' or a scientifically proven
alternative, and the ability to flip through cards in short spontaneous sessions (e.g.
on the tube) or planned sittings (e.g. nailing a chapter in COMP0066). The learner must
also be kept motivated by very lightweight Duolingo-like features — low-hanging fruit
only. Performing well in the exams is the point, and exam-date awareness is
non-negotiable."

## Context

One learner. Four subjects, two of them examined within a month of this spec:

| Subject               | Cards today | Exam                |
| --------------------- | ----------- | ------------------- |
| COMP0066 Programming  | 53          | 2026-12-14          |
| COMP0068 CA&OS        | 43          | 2026-12-15          |
| COMP0070 Algorithmics | 26          | May 2027 (date TBD) |
| COMP0178 Databases    | 22          | May 2027 (date TBD) |

144 cards exist now across 29 chapters. A further CSV of new cards arrives every
Wednesday. There are roughly four Wednesdays before the December exams.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Study what is due, exam first (Priority: P1)

The learner opens the application with a few minutes to spare, taps once, and is shown
the single most valuable card to review right now. They try to recall the answer, reveal
it, rate how it went on a four-point scale, and move to the next card. The queue is
ordered so that the subject with the nearest exam is cleared first. Nothing the learner
reviews will be scheduled to reappear after that subject's exam.

**Why this priority**: This is the product. Without it there is no learning and no exam
benefit; with it alone the learner is already better off than with a paper stack.

**Independent Test**: Load the existing 144-card CSV, open a session, grade a run of
cards, and verify each card's next review date is in the future, is consistent with FSRS
for the grade given, and never falls after that card's subject exam date.

**Acceptance Scenarios**:

1. **Given** cards are due in COMP0066 (exam in 31 days) and COMP0070 (exam in May),
   **When** the learner starts a session, **Then** COMP0066 cards are presented before
   COMP0070 cards.
2. **Given** a card is shown, **When** the learner reveals the answer, **Then** exactly
   four grade options are offered: Again, Hard, Good, Easy.
3. **Given** the learner grades a card Good and FSRS returns an interval that would land
   after the subject's exam date, **When** the grade is saved, **Then** the next review
   is set no later than that exam date.
4. **Given** the learner grades a card Again, **When** the session continues, **Then**
   that card reappears in the same session before the session can end.
5. **Given** no cards are due in any subject, **When** the learner opens the
   application, **Then** they are told they are clear for today and offered a drill
   (User Story 5) instead of an empty screen.
6. **Given** a card was graded, **When** the learner closes the application mid-session,
   **Then** that grade is already saved and the remaining cards are offered again on
   reopening.

---

### User Story 2 - Wednesday import (Priority: P2)

Every Wednesday a CSV containing only new cards arrives. The learner uploads it. The new
cards join the deck as unseen cards, existing cards and their review history are
untouched, and the learner can see how many cards arrived.

**Why this priority**: The deck must keep growing with the course, and an import that
damages history would destroy the product's value.

**Independent Test**: Import a file of new cards into a deck that already has review
history, then import the same file again, and verify the card count rises exactly once
and no existing card's schedule or history changed.

**Acceptance Scenarios**:

1. **Given** a CSV with the fixed header `id,subject,chapter,question,answer`, **When**
   the learner imports it, **Then** every row becomes an unseen card and the learner is
   shown the number added.
2. **Given** a file has already been imported, **When** the learner imports it again,
   **Then** no cards are duplicated, no card's schedule changes, and the learner is told
   that nothing was new.
3. **Given** a row has an empty question or answer, **When** the file is imported,
   **Then** that row is rejected, the remaining rows are imported, and the rejected row
   is reported with its id.
4. **Given** a file introduces a subject not seen before, **When** it is imported,
   **Then** the subject appears in the deck and the learner is prompted to set its exam
   date.

---

### User Story 3 - See how ready I am (Priority: P3)

The learner wants the paper-stack glance: how much is cleared, how much lies ahead, and
whether that is good enough given the exam dates. For each subject they see a countdown,
the stack split into confident and not-yet-confident, and the honest number of cards per
day needed to cover the subject before its exam.

**Why this priority**: This is the job a physical stack does for free and the reason
exam-date awareness is non-negotiable. It is separable from studying, so it ships after
the core loop.

**Independent Test**: With a known deck and known exam dates, verify the displayed
counts, the days remaining, and the required cards-per-day figure against the stored
data.

**Acceptance Scenarios**:

1. **Given** the deck as it stands, **When** the learner opens the readiness view,
   **Then** each subject shows days until its exam, a confident / remaining split, and a
   required pace in cards per day.
2. **Given** the current pace is not enough to cover a subject before its exam, **When**
   the learner views that subject, **Then** the shortfall is stated plainly rather than
   hidden or softened.
3. **Given** a subject has no exam date set, **When** the learner views it, **Then** it
   is shown without a countdown and with a prompt to set a date.
4. **Given** the learner drills into a subject, **When** the chapter list is shown,
   **Then** each chapter shows its own confident / remaining split.
5. **Given** a subject's exam date has passed, **When** the learner opens the readiness
   view, **Then** that subject is shown as examined and no longer competes for queue
   priority.

---

### User Story 4 - Same deck on laptop and phone (Priority: P4)

The learner signs in with their Google account. Work done on the laptop in the evening is
reflected on the phone the next morning, and vice versa.

**Why this priority**: Spontaneous sessions happen on the phone and planned sittings on
the laptop; the deck has to be one deck. It is a precondition for daily use but delivers
nothing on its own.

**Independent Test**: Grade cards signed in on one device, open the application signed in
on a second device, and verify the schedule, streak and counts match.

**Acceptance Scenarios**:

1. **Given** the learner is not signed in, **When** they open the application, **Then**
   the only action offered is signing in with Google.
2. **Given** the learner graded cards on the laptop, **When** they open the phone,
   **Then** those cards are no longer due and the counts agree.
3. **Given** the learner is signed in, **When** they install the application to the home
   screen, **Then** it opens without a browser chrome and resumes signed in.
4. **Given** another person's account signs in, **When** they open the application,
   **Then** they see none of this learner's cards, history or progress.

---

### User Story 5 - Fast-track a chapter or a subject (Priority: P5)

Two days before the COMP0066 exam the learner wants to nail Collections, whether or not
those cards are due. They pick a subject or chapter and drill it. Because this is cramming
rather than scheduled review, it is logged but it does not rewrite the FSRS schedule.

**Why this priority**: The named use case ("nailing a chapter in COMP0066") and the way
revision actually happens before an exam. It sits behind the core loop because a wrong
implementation here would corrupt scheduling.

**Independent Test**: Record a chapter's schedules, run a drill over that chapter, and
verify every card's next review date and FSRS state are unchanged while the drill is
recorded in history.

**Acceptance Scenarios**:

1. **Given** the learner picks a chapter, **When** they start a drill, **Then** all cards
   in that chapter are presented regardless of due date.
2. **Given** the learner grades a card during a drill, **When** the grade is saved,
   **Then** the card's next review date and scheduling state are unchanged.
3. **Given** a drill is finished, **When** the learner views the session summary, **Then**
   the drill's accuracy is shown and it is labelled as a drill, not as scheduled review.
4. **Given** the learner wants only the cards they keep failing, **When** they start a
   drill, **Then** they can restrict it to cards that are not yet confident.

---

### User Story 6 - Keep me coming back (Priority: P6)

Four small things, and no more: a streak of consecutive days studied, a daily target ring
derived from the exam maths, a summary at the end of every session, and a mastery marker
per chapter.

**Why this priority**: Genuinely valuable but strictly the last slice, and the easiest
place to over-build.

**Independent Test**: Study on consecutive days and verify the streak increments; skip a
day and verify it resets to zero; complete a session and verify the summary figures match
the grades given.

**Acceptance Scenarios**:

1. **Given** the learner completed at least one scheduled review today, **When** the day
   ends, **Then** the streak counts today.
2. **Given** the learner studied nothing yesterday, **When** they open the application
   today, **Then** the streak reads zero and no guilt message is shown.
3. **Given** a daily target of N cards, **When** the learner has reviewed M of them,
   **Then** a ring shows M of N and completes at N.
4. **Given** a session ends, **When** the summary is shown, **Then** it reports cards
   reviewed, accuracy, and how the subject's readiness moved.
5. **Given** every card in a chapter is confident, **When** the learner views that
   chapter, **Then** it is marked mastered.

### Edge Cases

- **Connectivity drops mid-session** (the tube): grades given while the connection is
  down are buffered and flushed on reconnection; the learner is shown an unobtrusive
  "not saved yet" state and is never silently robbed of work. Study cannot _start_
  without a connection.
- **Backlog larger than the days remaining allow**: covering the 96 December cards plus
  roughly four more imports needs about eight cards a day, which is comfortable — but a
  late import, a missed fortnight or a tighter exam date can make the required pace
  impossible. In that case the readiness view states the shortfall; the application does
  not quietly drop cards to make the target look achievable.
- **Exam date passes** while cards are still not confident: the subject stops claiming
  queue priority and its cards return to unclamped FSRS scheduling.
- **Clock and timezone**: the day boundary is midnight in the learner's stored timezone,
  so a laptop in one timezone and a phone in another agree on what "today" is.
- **Same card graded on two devices at once**: the later write wins; history keeps both
  reviews.
- **A card whose FSRS interval is clamped repeatedly** must not collapse to an interval
  shorter than one day, which would turn the final week into an unbounded loop.
- **Import of a file that is not the fixed format** (wrong header, wrong column count):
  rejected whole, with the reason stated; nothing is partially applied.
- **Very long answers**: the deck's longest answer is 256 characters today; a card must
  remain readable on a phone without the grade buttons moving.
- **Suspended or flagged cards** are excluded from the due queue but still counted as not
  confident in readiness figures.

## Requirements _(mandatory)_

### Functional Requirements

**Cards and import**

- **FR-001**: System MUST accept CSV files with the fixed header
  `id,subject,chapter,question,answer`, UTF-8 encoded, with quoted fields.
- **FR-002**: System MUST treat the CSV `id` as the permanent identity of a card.
- **FR-003**: System MUST make import idempotent: re-importing a row whose id already
  exists changes neither the card nor its history.
- **FR-004**: System MUST reject individual malformed rows (missing question or answer)
  while importing the rest, and report each rejection with its id.
- **FR-005**: System MUST reject an entire file whose header does not match the fixed
  format, without applying any part of it.
- **FR-006**: System MUST report, after every import, how many cards were added, skipped
  and rejected.
- **FR-007**: System MUST NOT provide any means of creating or editing card content
  in-application.
- **FR-008**: Users MUST be able to suspend and un-suspend a card, and to flag a card for
  later attention.
- **FR-009**: System MUST render question and answer text as Markdown with inline code,
  without a mathematical typesetting engine.
- **FR-010**: System MUST derive subjects and chapters from the imported data rather than
  from a fixed list.

**Scheduling**

- **FR-011**: System MUST schedule reviews using FSRS, via a maintained library.
- **FR-012**: System MUST offer exactly four grades, matching FSRS ratings: Again, Hard,
  Good, Easy.
- **FR-013**: System MUST persist each grade immediately as its own review record, so no
  completed card is lost if a session is abandoned.
- **FR-014**: System MUST hold, per card, the scheduling state FSRS requires, and the
  full review history.
- **FR-015**: System MUST constrain a card's next review so that it falls no later than the
  start of its subject's exam day, whenever at least one whole day remains before that
  moment. A review taken within the final 24 hours is subject to a one-day minimum
  interval, so it falls after the exam has begun; by then there is no revision left to
  schedule, and this is the documented limit of the guarantee rather than an exception to
  it.
- **FR-016**: System MUST order the due queue by exam proximity: the subject with the
  nearest future exam first, then remaining subjects, then subjects whose exam has passed.
- **FR-017**: Within a subject, System MUST present lapsed cards before cards due longest,
  and new cards after due reviews.
- **FR-018**: System MUST re-present a card graded Again within the same session until it
  is graded Good or Easy, or the learner ends the session.
- **FR-019**: System MUST NOT cap the number of new cards introduced per day.
- **FR-020**: System MUST stop applying exam priority and the exam clamp to a subject once
  its exam date has passed.

**Exams and readiness**

- **FR-021**: Users MUST be able to set, change and clear an exam date per subject.
- **FR-022**: System MUST show, per subject, the days remaining until its exam.
- **FR-023**: System MUST define a card as _confident_ when its current scheduling
  interval is 21 days or longer and its most recent review was not a lapse.
- **FR-024**: System MUST show, per subject and per chapter, how many cards are confident
  and how many remain, as a proportion and not only as a number.
- **FR-025**: System MUST compute and display the pace, in cards per day, required to give
  every card in a subject at least one successful review before that subject's exam.
- **FR-026**: System MUST state plainly when the required pace exceeds what the remaining
  days allow.
- **FR-027**: System MUST show a forecast of review volume for the coming seven days.

**Sessions**

- **FR-028**: Users MUST be able to start a session of due cards in one action from the
  application's entry screen, with no configuration.

  _Amended 2026-12-08_ by FR-128 and FR-136. A session is a subject, not the due cards
  across all of them: the entry screen lists the subjects nearest exam first and a tap on
  one starts it, which is still one action and still no configuration. The global queue
  chose a subject silently and never said which, so three hours in it could end with
  nothing to show. See `specs/023-piles/spec.md`.

- **FR-029**: Users MUST be able to start a drill restricted to a subject, a chapter, or
  the not-yet-confident cards within either, including cards that are not due.

  _Retired 2026-12-08_ by FR-128. Every session now reaches every card in the subject
  whether it is due or not, so there is nothing left for a separate drill to be. The
  chapter scope survives as an option on the subject session; the confidence filter does
  not, because choosing which cards to leave out is the scheduler's job (Principle III).

- **FR-030**: System MUST NOT alter a card's scheduling state or next review date as a
  result of a drill, while still recording the drill in review history.

  _Retired 2026-12-08_ by FR-138. This requirement is what made hours of study report no
  progress: a session forbidden to move anything had nothing honest to show at the end of
  it. There is one kind of review now and it schedules. The drill rows already in history
  stay as they are (Principle VI) and the views still hold them out of coverage and the
  streak.

- **FR-031**: System MUST buffer grades given during a loss of connectivity and flush them
  on reconnection, indicating unsaved state to the learner.
- **FR-032**: System MUST allow a session to be abandoned and resumed, offering the cards
  not yet graded.

  _Amended 2026-12-09_ by FR-139. Satisfied for a subject session by a stored arrangement
  rather than by derivation. This requirement was free while a session was the due queue:
  a graded card left today's window, so reopening the application offered what was
  outstanding. FR-128 made a session the whole of a subject, due or not, and that property
  went with it — reopening offered the subject from the top. A session now keeps its pass,
  its piles and its place. See `specs/026-session-resume/spec.md`.

- **FR-033**: System MUST present grading controls within thumb reach on a phone-sized
  viewport, and MUST NOT move them as answer length varies.

**Account and data**

- **FR-034**: System MUST offer Google as the only sign-in method in the interface.

  _Amended 2026-11-15._ As written, this also required that no other method exist at the
  service. The Supabase project now accepts email sign-in as well, so that a test account can
  reach the deployed application — Google's passkey challenge makes that impossible otherwise.
  Registration is open. This is a deliberate trade and not an oversight: FR-035 is what keeps
  it safe, since every account sees only its own deck, and an account that signs up from
  outside gets an empty one. The sign-in screen still offers no form but Google.

  _Superseded 2026-12-08_ by FR-080. The interface now offers an address and a password and
  nothing else, and Google is gone from it: a Google round-trip cannot be handed to someone
  being introduced to the application. The accounts Google created still work — their
  addresses are in `auth.users` already and a password is set in the dashboard.

- **FR-035**: System MUST scope all cards, scheduling state, history and progress to the
  signed-in account, with no cross-account visibility.

  _Superseded 2026-12-08_ by FR-085 and FR-086. Cards are now one deck that every account
  reads, written only by a curator; the scoping this requirement asked for holds in full for
  scheduling state, history, suspensions, flags and every figure derived from them. See
  `specs/022-accounts-and-shared-deck/spec.md`.

- **FR-036**: System MUST keep a single deck state shared across the learner's devices.
- **FR-037**: System MUST be installable to a phone home screen and resume signed in.
- **FR-038**: Users MUST be able to export their cards and full review history.
- **FR-039**: System MUST use midnight in the learner's stored timezone as the day
  boundary for due dates, streaks and daily targets.

**Motivation**

- **FR-040**: System MUST count a streak of consecutive days on which at least one
  scheduled review was completed, and MUST reset it to zero after a day with none.
- **FR-041**: System MUST NOT provide streak freezes, rest days, or any recovery
  mechanism.
- **FR-042**: System MUST show a daily target derived from the required exam pace, and
  progress towards it.

  _Retired 2026-12-08_ by FR-129. The target was feedback on the entry screen standing in
  for feedback the session itself never gave; the pile bar gives it where the work happens.
  The required pace in cards per day is not retired with it — Principle I makes it
  non-negotiable, and `/readiness` is where it is stated.

- **FR-043**: System MUST show an end-of-session summary: cards reviewed, accuracy, and
  the change in the subject's readiness.

  _Extended 2026-12-08_ by FR-135. The summary also reports how many passes the session
  took, how many cards ended cleared, and how many are carried into the next sitting.

- **FR-044**: System MUST mark a chapter as mastered when every unsuspended card in it is
  confident.
- **FR-045**: System MUST NOT send reminders or push notifications.
- **FR-046**: System MUST NOT implement experience points, levels, currencies, lives,
  leaderboards or guilt messaging.

### Key Entities

- **Learner**: the single account holder, identified by their Google identity; holds the
  timezone used for the day boundary.
- **Subject**: a course, derived from imported data; carries an optional exam date.
- **Chapter**: a grouping of cards within a subject, derived from imported data.
- **Card**: a question and answer with a permanent imported id, belonging to one chapter
  of one subject; may be suspended or flagged.
- **Scheduling State**: per card, the FSRS state needed to compute the next review, plus
  the next review date after any exam clamp.
- **Review**: one grading event — card, grade, timestamp, whether it was scheduled review
  or a drill, and the interval it produced.
- **Session**: a bounded run of reviews of one kind (due session or drill), used for the
  end-of-session summary.
- **Import Batch**: one uploaded CSV — when it was imported, and what it added, skipped
  and rejected.
- **Daily Activity**: per learner per day, reviews completed and target met, backing the
  streak and the target ring.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: Every unsuspended COMP0066 and COMP0068 card receives at least one review
  in the seven days before its exam, provided the learner meets the displayed daily
  target.
- **SC-002**: Across the full review history, every review taken more than 24 hours before
  its subject's exam day begins is scheduled to recur before that exam — zero exceptions.
  Reviews taken inside the final 24 hours are excluded, because the one-day minimum
  interval in FR-015 necessarily carries them past the exam.
- **SC-003**: From opening the application on a phone, the learner is grading the first
  card within three taps and ten seconds.
- **SC-004**: A ten-card due session can be completed one-handed in under two minutes.
- **SC-005**: A weekly import of new cards completes with no manual data correction and
  changes no existing card's next review date.
- **SC-006**: Re-importing an already-imported file adds zero cards and alters zero
  schedules.
- **SC-007**: Grades given during a sixty-second loss of connectivity are all persisted
  once the connection returns.
- **SC-008**: Confident and remaining counts shown for a subject match the stored
  scheduling state exactly, at every point in a session.
- **SC-009**: The required-pace figure for a subject is reproducible by hand from card
  counts and days remaining.
- **SC-010**: The learner can state, within five seconds of opening the application, how
  many cards stand between them and each December exam.

## Assumptions

- One learner, one Google account. No sharing, no classes, no second user.
- Study requires a connection. Only in-session grade submission tolerates a brief drop
  (FR-031); the application does not provide offline study, and the deck is not cached for
  use without a connection. This is a deliberate accepted limitation against the stated
  "on the tube" use case.
- FSRS runs with its default parameters and a desired retention of 0.90. Parameter
  optimisation against this learner's own history is out of scope.
- Weekly CSVs contain only new cards, with ids that are unique and never reused. The
  application still enforces idempotence rather than trusting this.
- Card content is plain prose with occasional ASCII mathematics (`2^n`, `16^k`) and short
  code fragments; the current deck has no images, audio or multi-line fields.
- Cards are one-directional: question to answer. No reverse testing, no typed answers —
  recall is self-assessed, as with a paper stack.
- Exam dates are entered by the learner. COMP0066 is 2026-12-14 and COMP0068 is
  2026-12-15. COMP0070 and COMP0178 are in May 2027:
  **[NEEDS CLARIFICATION: exact exam dates for COMP0070 Algorithmics and COMP0178
  Databases — until set, those subjects schedule without a clamp and rank last in the
  queue]**
- The first 144 cards are a backlog to be worked through without a new-card cap; the
  learner accepts the resulting first-week load.
- "At least one successful review before the exam" is the coverage bar for exam readiness
  (SC-001); full FSRS maturity on every card before December is not achievable and is not
  the target.

## Out of Scope

Offline study and deck caching; push notifications and reminders; in-application card
authoring or editing; multiple learners, sharing or collaboration; images, audio or
LaTeX in cards; reverse or typed-answer cards; FSRS parameter optimisation; experience
points, levels, currencies, lives or leaderboards; importing from Anki or other apps.
