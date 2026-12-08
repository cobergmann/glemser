# Feature Specification: Crunch Mode

**Feature Branch**: `024-crunch-mode`

**Created**: 2026-12-08

**Status**: Draft

**Input**: User description: "A new mode for the student who notices too late that they need
to study for an exam, so the algorithms for scheduled recall cannot be applied. Surviving an
undergrad with heavy iterations on flashcards the week before the exam, without attending a
single lecture, is possible and gets a good mark. Make sure the exam day is not considered a
learning day — only some final, light review."

## Context

The evidence behind this feature, with the numbers and the sources, is in
[`exec-summary.md`](./exec-summary.md). This document assumes it and does not restate it.

Glemser schedules in days. That is the right unit for a learner who starts eight weeks out and
the wrong unit for one who starts on Sunday for a Thursday exam, which is the ordinary case. In
the short-horizon case every card is due at once, `subjectPace()` already reports a required pace
beyond `PRACTICAL_DAILY_CEILING`, and the only thing on offer is a drill — one walk through the
stack in chapter order that deliberately changes nothing (FR-030).

Today is 2026-12-08. COMP0066 is examined on 2026-12-14 and COMP0068 on 2026-12-15: six days,
then two exams a day apart. The back-to-back pair is not a hypothetical edge case for this
feature, it is the first thing it will meet, and it is why every exam-day rule below is written
per subject rather than per day.

Crunch mode is the scheduler for a horizon measured in hours, and its hard boundary is the night
before: **the exam day is not a learning day.**

### A note on numbering

Functional requirements and success criteria are one append-only sequence across the whole
project, not per-spec. The code cites FR numbers in comments throughout, so a second FR-001 in a
second spec would make every one of those citations ambiguous. Spec 001 holds FR-001–FR-046 and
SC-001–SC-010; spec 022 holds FR-079–FR-094 and SC-018–SC-023. This spec therefore starts at
FR-095 and SC-024.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Plan the days I actually have (Priority: P1)

The learner opens the application six days before an exam with most of the subject untouched. The
pace needed is already beyond reach, and the application says so. Instead of a number that only
reports the loss, it offers a crunch: it asks how much time the learner can give it, divides the
hours remaining **before the exam day** into sittings, and states what is reachable in them and
what is not. The cards it cannot fit are named and counted rather than quietly dropped.

**Why this priority**: Without the plan there is no mode. The plan is also the only place where
the triage can be stated honestly, and an unstated triage is the failure this feature exists to
prevent — losing two chapters' marks on exam day without warning.

**Independent Test**: Set an exam six days out with a stack larger than the budget allows, start a
crunch, and verify the plan's last sitting ends before the exam day begins, that the sittings span
at least one night, and that the count of excluded cards plus the count of included cards equals
the unsuspended stack.

**Acceptance Scenarios**:

1. **Given** a subject whose required pace exceeds `PRACTICAL_DAILY_CEILING`, **When** the learner
   opens the entry screen, **Then** a crunch for that subject is offered in one action.
2. **Given** an exam on 2026-12-14 at 09:00, **When** a crunch is planned on 2026-12-08, **Then**
   no sitting is placed on 2026-12-14, and the final sitting falls on 2026-12-13.
3. **Given** a plan spanning two or more days, **When** it is shown, **Then** it contains at least
   one overnight gap, and the gap is stated as part of the method rather than as dead time.
4. **Given** a budget that reaches 180 of 420 unsuspended cards, **When** the plan is shown,
   **Then** it states that 240 cards will not be shown, and which they are.
5. **Given** the learner has set an exam date but no exam time, **When** a crunch is planned,
   **Then** 09:00 in their timezone is used and labelled as a default they can change.

---

### User Story 2 - Never see the same card twice in a row (Priority: P2)

The learner works through a sitting. Cards come back within the sitting, but never immediately —
there are always other cards in between. A card answered correctly leaves for the rest of that
sitting and returns in the next one. The learner cannot mark a card as finished: the application
decides when a card is done, and it takes three correct recalls in three different sittings.

**Why this priority**: This is the whole methodological content of the mode. A rotation with a
minimum lag and an application-owned stopping rule is the difference between a crunch and the
massed repetition the evidence ranks last at every retention interval tested.

**Independent Test**: Run a sitting over a 30-card scope and verify from the review history that
no card was presented twice with fewer than the minimum number of intervening cards, that no card
left the rotation permanently on a single correct recall, and that no control exists to retire a
card by hand.

**Acceptance Scenarios**:

1. **Given** a card is graded Again, **When** the sitting continues, **Then** the card is
   re-presented later in that sitting but never before the minimum lag has passed.
2. **Given** a card is graded Good or Easy, **When** the sitting continues, **Then** that card is
   not shown again in that sitting.
3. **Given** a card has been recalled correctly once in each of two earlier sittings, **When** it
   is recalled correctly in a third, **Then** it is at criterion and leaves the crunch.
4. **Given** a card has been recalled correctly three times inside one sitting, **When** the
   sitting ends, **Then** it is not at criterion and appears in the next sitting.
5. **Given** a card the learner feels certain of, **When** they look for a way to drop it from the
   rotation, **Then** no such control exists.
6. **Given** a subject with eleven chapters in scope, **When** a sitting runs, **Then** cards are
   drawn from one rotation across the whole scope and not from one chapter at a time.

---

### User Story 3 - The exam day is for a last look, not for learning (Priority: P3)

It is the morning of the exam. The learner opens the application. There is no session to grind:
the crunch finished last night. What is offered is a last look — a short, capped pass over the
cards that were still shaky, with a stated end. It shows nothing the learner has never seen. It
changes no schedule, moves no progress meter, and chases no card that fails. It can be abandoned
halfway with no consequence, because the learner has somewhere to be.

**Why this priority**: The exam-day rule is what keeps the mode from degenerating into panic. It
also closes a hole the original spec documented: SC-002 had to exempt reviews taken inside the
final 24 hours, because the one-day minimum interval carried them past the exam. If no review
taken on the exam day touches scheduling state, the exemption is no longer needed.

**Independent Test**: With an exam set for today, open the application and verify that the only
session offered for that subject is the last look, that it contains no previously-unseen card,
that it stops at its stated cap, and that after it every affected card's `card_states` row is
byte-for-byte what it was before.

**Acceptance Scenarios**:

1. **Given** an exam today at 09:00, **When** the learner opens the application at 07:30, **Then**
   the only session offered for that subject is the last look, and no crunch sitting is offered.
2. **Given** a last look is offered, **When** it starts, **Then** its length is stated up front as
   a number of cards and an upper bound in minutes, and it ends there.
3. **Given** cards the learner has never seen remain in the subject, **When** the last look is
   assembled, **Then** none of them is included.
4. **Given** a card is graded during the last look, **When** the grade is saved, **Then** it is
   written to review history and the card's scheduling state and next review date are unchanged.
5. **Given** a card is graded Again during the last look, **When** the session continues, **Then**
   the answer is shown and the session moves on; the card is not re-presented.
6. **Given** the last look is closed after three of twelve cards, **When** the learner reopens the
   application, **Then** nothing reports a failure, and no streak or target is affected.
7. **Given** every card in the subject was recalled correctly in the final sitting, **When** the
   learner opens the application on exam day, **Then** they are told nothing is shaky and offered
   no session.
8. **Given** the exam's start time has passed, **When** the learner opens the application,
   **Then** that subject behaves as an examined subject under FR-020.

---

### User Story 4 - Know what I am actually ready for (Priority: P4)

The learner wants to know, before bed on the last night, how much of the subject is in place. The
application reports exam-ready cards — those that reached criterion — as a proportion, beside the
existing confident count, with the two kept visibly distinct. Neither figure is allowed to borrow
the other's meaning.

**Why this priority**: A crammed card cannot become confident as FR-023 defines it: that needs a
21-day interval, and the exam clamp caps the interval at the days remaining. The existing meter is
structurally unable to move during a crunch, so the mode needs its own, and the one thing it must
not do is loosen FR-023 to make the old meter move.

**Independent Test**: Run a crunch to criterion on ten cards three days before an exam, then
verify that exam-ready reads 10, that confident still reads 0, and that both appear with their own
labels.

**Acceptance Scenarios**:

1. **Given** a card at criterion with an interval of three days, **When** readiness is shown,
   **Then** it counts as exam-ready and not as confident.
2. **Given** both figures are shown, **When** the learner reads the screen, **Then** each is
   labelled and shown as a proportion, not only as a number.
3. **Given** cards are graded during the last look on exam day, **When** readiness is shown,
   **Then** the exam-ready count is unchanged from the end of the previous day.
4. **Given** a crunch has ended, **When** the closing screen is shown, **Then** it states once
   that this was built for the exam, that much of it will be lost, and that normal reviews resume.

---

### User Story 5 - Two exams, one day apart (Priority: P5)

COMP0066 is examined on the 14th and COMP0068 on the 15th. On the morning of the 14th the learner
gets a last look at COMP0066 and nothing else. After that exam has started, the 14th becomes an
ordinary crunch day for COMP0068 — its final one, because the 15th is its exam day.

**Why this priority**: The deck this application exists for has this shape. A rule applied per day
instead of per subject would either forbid COMP0068's last and most valuable crunch day or allow
COMP0066 learning on its own exam morning.

**Independent Test**: Set the two December exam dates, then query the plan as of 2026-12-14 at
07:00 and again at 11:00, and verify the first offers only COMP0066's last look while the second
offers COMP0068 crunch sittings.

**Acceptance Scenarios**:

1. **Given** exams on the 14th and 15th, **When** the learner opens the application at 07:00 on
   the 14th, **Then** COMP0066's last look is offered and no COMP0068 sitting is.
2. **Given** COMP0066's exam start time has passed on the 14th, **When** the learner opens the
   application, **Then** COMP0068 crunch sittings are offered and COMP0068's plan treats that
   evening as its final sitting.
3. **Given** it is the 15th, **When** the learner opens the application before COMP0068's exam,
   **Then** only COMP0068's last look is offered, and COMP0066 is an examined subject.

### Edge Cases

- **A crunch started on the exam day itself.** The mode does not pretend. It states that a crunch
  needs at least one night and offers the last look only, over the cards it judges most valuable
  within the cap, labelled as a warm-up rather than as learning.
- **A scope smaller than the minimum lag.** With six cards in the rotation, a minimum lag of ten
  is impossible. The lag becomes the whole remaining rotation: every other card first, then the
  repeat.
- **A budget smaller than one sitting.** If the reachable count rounds to zero, the mode says the
  budget is not enough to be worth a plan and offers the honest alternative — one pass, breadth
  only, no criterion — rather than a plan it cannot keep.
- **An exam date in the past with a crunch in progress.** FR-020 already governs: the subject is
  examined, the clamp lifts, and the crunch is over whether or not it reached criterion.
- **An exam time edited mid-crunch.** The plan is recomputed from the new time; sittings already
  taken are history and are not re-planned.
- **Midnight crossings.** The day boundary is midnight in the learner's stored timezone (FR-039),
  so a sitting that begins at 23:40 on the 13th is a sitting on the 13th and may run past midnight
  into the exam day. It is the last one; no new sitting starts after midnight.
- **Suspended cards.** Out of scope for a crunch exactly as they are out of the due queue (FR-008),
  and out of the triage denominator.
- **Connectivity lost mid-sitting.** Grades buffer and flush as they already do (FR-031). The
  rotation is client-side, so a sitting survives a tunnel.

## Requirements _(mandatory)_

### Functional Requirements

**Exam time and entry**

- **FR-095**: System MUST hold an exam _time_ alongside each subject's exam date, as a property of
  the shared subject written only by a curator, exactly as FR-093 requires of the date. Absent a
  time, System MUST use 09:00 in the learner's stored timezone and MUST label it as a default.
- **FR-096**: System MUST offer a crunch for a subject, in one action from the entry screen, when
  that subject's required pace exceeds `PRACTICAL_DAILY_CEILING` or its exam is within 72 hours.
- **FR-097**: System MUST NOT require any configuration beyond a time budget to start a crunch, and
  MUST default that budget from the hours remaining.

**Planning and triage**

- **FR-098**: System MUST end a crunch plan at the last moment of the day before the subject's exam
  day, in the learner's timezone, and MUST NOT place a crunch sitting on the exam day.
- **FR-099**: System MUST present the plan as a sequence of sittings with start times and lengths.
- **FR-100**: When a plan spans more than one day, System MUST place at least one overnight gap
  between sittings and MUST state that the gap is part of the method.
- **FR-101**: System MUST compute how many cards the budget reaches, from the budget and the
  learner's own observed time per card, and MUST state that figure before the first sitting.
- **FR-102**: When the reachable count is lower than the unsuspended cards in scope, System MUST
  state how many cards are excluded and which they are.
- **FR-103**: System MUST order triage by prospect: cards with history and a recent near miss
  first, never-seen cards next, cards failed repeatedly across earlier sittings last.

**The rotation**

- **FR-104**: System MUST NOT re-present a card within a sitting until a minimum number of other
  cards have intervened. Where the remaining rotation is smaller than that minimum, every other
  remaining card MUST intervene instead.
- **FR-105**: System MUST derive the shape of the lags from the time remaining to the exam:
  expanding lags inside the final hours, equal lags with a delayed first retrieval beyond a day.
- **FR-106**: System MUST draw a sitting from one rotation across the whole scope, and MUST NOT
  subdivide the scope into per-chapter stacks.
- **FR-107**: System MUST remove a card from the current sitting on a correct recall, and MUST
  return it in a later sitting until it is at criterion.
- **FR-108**: System MUST define a card as _at criterion_ when it has been recalled correctly three
  times, with no two of those recalls in the same sitting.
- **FR-109**: System MUST own the decision to retire a card, and MUST NOT provide any control by
  which the learner retires, skips or drops a card from the rotation.
- **FR-110**: Within a crunch sitting, FR-018's re-presentation of a card graded Again MUST be
  subject to FR-104: the card returns within the sitting, but not immediately.

**The exam day**

- **FR-111**: On a subject's exam day, before its exam time, System MUST offer that subject's
  _last look_ and no other session for that subject.
- **FR-112**: System MUST restrict the last look to cards the learner has already seen in the
  crunch whose most recent grade was Again or Hard, and MUST NOT include a card the learner has
  never seen.
- **FR-113**: System MUST cap the last look and MUST state the cap, as a number of cards and an
  upper bound in minutes, before it begins.
- **FR-114**: System MUST NOT alter a card's scheduling state or next review date as a result of
  the last look, while still recording it in review history.
- **FR-115**: System MUST NOT count a last-look retrieval toward criterion, and MUST NOT let the
  last look change any readiness figure.
- **FR-116**: During the last look, System MUST reveal the answer to a card graded Again and move
  on, and MUST NOT re-present it.
- **FR-117**: System MUST allow the last look to be abandoned at any point with no effect on the
  streak, the daily target, or any other motivation feature.
- **FR-118**: When no card qualifies for the last look, System MUST say so and offer no session.
- **FR-119**: System MUST exclude a subject's cards from the ordinary due queue on that subject's
  exam day before its exam time.
- **FR-120**: Once a subject's exam time has passed, System MUST resume ordinary behaviour for it
  under FR-020.

**Reporting**

- **FR-121**: System MUST show, per subject and per chapter, how many cards are _exam-ready_ — at
  criterion per FR-108 — as a proportion and not only as a number.
- **FR-122**: System MUST show exam-ready and confident (FR-023) as separate, separately labelled
  figures, and MUST NOT redefine confident to accommodate a crunch.
- **FR-123**: System MUST freeze a subject's exam-ready count at the end of the day before its
  exam.
- **FR-124**: At the end of a crunch, System MUST state once that the work was optimised for the
  exam, that much of it will be lost, and that ordinary reviews resume.

**Scheduling and data**

- **FR-125**: System MUST produce every crunch interval through FSRS configuration — learning and
  relearning steps in minutes and hours, the graduating interval, desired retention, and the
  existing exam clamp — and MUST NOT compute intervals by hand.
- **FR-126**: System MUST record every crunch and last-look review in review history,
  distinguishable by mode from a scheduled review and from a drill, and included in the export.
- **FR-127**: System MUST buffer and flush crunch grades exactly as FR-031 requires.

### Key Entities

- **Exam time**: the hour at which a subject's exam begins, in the learner's timezone. Extends the
  existing exam date, which is all the schema holds today.
- **Crunch plan**: for one subject, the sittings between now and the end of the day before the
  exam, the reachable card count, and the excluded cards. Derived, not authored.
- **Sitting**: one planned run of a rotation, with a start time and a length. The unit the criterion
  is counted in, which is why it is a stored thing and not merely a session.
- **Rotation**: the cards in scope for a sitting, with each card's position and lag. Lives for the
  duration of the sitting.
- **Criterion record**: per card, the correct recalls and the sitting each belonged to. The one
  definition of exam-ready, held in one place for the same reason `card_confidence` is.
- **Last look**: the capped, history-only exam-morning session.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-024**: Across the full review history, no review taken on a subject's exam day alters that
  card's scheduling state or next review date — zero exceptions. SC-002's exemption for reviews
  inside the final 24 hours is withdrawn.
- **SC-025**: Across every crunch sitting in history, no card was presented twice with fewer
  intervening cards than FR-104 requires — zero exceptions.
- **SC-026**: No card reached criterion on fewer than three distinct sittings — zero exceptions.
- **SC-027**: Every crunch plan spanning more than one day contains at least one overnight gap.
- **SC-028**: No last look has ever included a card the learner had not previously seen — zero
  exceptions.
- **SC-029**: A crunch is reachable in one action from the entry screen whenever FR-096's condition
  holds, and in no more than two taps thereafter to a first card.
- **SC-030**: The number of excluded cards stated in a plan equals the number actually withheld.
- **SC-031**: The application records, per exam, the share of reachable cards that reached
  criterion by the end of the day before, and first-attempt recall within the last look. These are
  process measures, recorded and reported. No target is attached to either, and no claim is made
  about the mark.

## Assumptions

- A small group of learners sharing one deck, as constitution 2.0.0 has it. The deck and its exam
  dates and times are shared and curator-written; a plan, its sittings, the criterion records and
  every figure derived from them are personal to the signed-in learner and visible to nobody else.
- No A/B comparison is available across learners and none is implied: comparing two learners'
  crunches would require reading another learner's progress, which Principle VI forbids.
- A crunch is a subject-at-a-time undertaking. Two subjects may each have a plan, but a sitting
  belongs to one subject.
- The learner's observed seconds per card, from existing review history, is a good enough estimate
  for the budget arithmetic. Where there is no history, a default is used and refined in place.
- The minimum lag, the lag shapes, the criterion of three and the last look's cap are judgement
  calls derived from the evidence rather than quantities the evidence fixes. Each lives in one
  place in the code, as `PRACTICAL_DAILY_CEILING` does, so it can be changed in one edit.
- Sleep in the overnight gap is advice, not something the application verifies.
- FSRS parameter optimisation remains out of scope; the mode configures FSRS, it does not retrain it.

## Out of Scope

Notifications or reminders to start a sitting (Principle V forbids pressure to open the
application, and the plan's timetable is information, not an alarm); offline study beyond the
existing grade buffer; a crunch spanning more than one subject in a single sitting; any estimate or
prediction of the exam mark; FSRS parameter optimisation; rescheduling or repairing the schedule
after the exam, which FR-020 already handles by lifting the clamp.

## Open Questions

- **[NEEDS CLARIFICATION]** Does Crunch mode replace drill, or sit beside it? Drill is cramming
  with the three things the evidence contradicts — learner-chosen scope, learner-chosen stopping
  point, no scheduling effect. The recommendation in `exec-summary.md` is to delete it and retire
  FR-029 and FR-030, keeping its scope picker as Crunch's triage input. Keeping both needs a
  justification against Principle IV. This blocks the plan: it decides whether `SessionMode` gains
  a third member or trades one.
- **[NEEDS CLARIFICATION]** Does the constitution need amending? Principle I is satisfied — nothing
  is scheduled past an exam, and FR-119 and SC-024 strengthen that. But Principle V governs claims
  about progress, and exam-ready (FR-121) is a second such claim. FR-023 is also no longer the only
  definition of readiness, which spec 001 wrote as though it were. This blocks implementation of
  User Story 4, not of User Stories 1 to 3.
