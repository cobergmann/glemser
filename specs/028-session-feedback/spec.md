# Feature Specification: The next session learns from the last

**Feature Branch**: `028-session-feedback`

**Created**: 2026-12-10

**Status**: Draft

**Input**: "We cannot have sessions running without a feedback loop. The physical stack of cards
would also be reordered so that in the next session you focus more on the ones you are weak in."

## Why

A subject session serves every unsuspended card in the subject, ordered by chapter and then by the
id the CSV gave it. `orderSubjectQueue` receives each card's due date, last grade and FSRS state
and uses none of them. Two sessions a day apart are therefore identical, whatever happened in the
first.

This was not an oversight in the code so much as a question nobody answered. Spec 023's proposal
promised that being "smart about which cards go back in the stack" would arrive free — "that is
FSRS, which drill was forbidden to consult" — and then its spec moved the question to Out of
Scope, deferring it to spec 024's triage. Spec 024 was written and never built. The implementation
still had to choose something, and chose deck order.

The evidence that was gathered for 024 is not in dispute and is not re-litigated here. Rawson et
al. (2018): three correct recalls inside one session returned 26% at a week; one correct recall in
each of three sessions returned 68%. That finding governs both halves of this feature — it is why a
card leaves the stack only after three separate days, and why a card that has had those three days
may rest rather than be ground again.

Numbering continues the project's one append-only sequence: spec 001 holds FR-001–FR-046, spec 024
FR-095–FR-127, spec 023 FR-128–FR-138, spec 026 FR-139–FR-143.

## Why not due dates alone

The obvious reducer — serve the cards FSRS says are due — fails in exactly the window this
application exists for. The exam clamp caps every interval at the days remaining, so a card
recalled well four days out is pushed to the exam date rather than to a sensible point inside the
week. Due-filtering during the run-up gives famine and then a flood on the one morning there is no
time. So the criterion decides whether a card has earned any rest at all, and FSRS decides how long
that rest is — bounded, as always, by the clamp.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Meet the weak cards first (Priority: P1)

The learner opens a subject they studied yesterday. The first cards are the ones they failed, not
chapter 1 question 1. A sitting cut short by life has therefore spent its time on the cards that
needed it.

**Why this priority**: It is most of the benefit and costs no change to what the sitting contains.

**Independent Test**: Fail five cards of a fifty-card subject, open the subject again, and verify
those five are the first five.

**Acceptance Scenarios**:

1. **Given** cards failed in an earlier session, **When** the subject is opened, **Then** they are
   the first cards of the opening pass.
2. **Given** a subject holding cards never reviewed, **When** the subject is opened, **Then** they
   follow the failed cards and precede cards already recalled.
3. **Given** a card failed on three or more separate days, **When** the stack is ordered, **Then**
   it comes last, behind cards with better prospects.

### User Story 2 - The stack shrinks as cards are learned (Priority: P2)

A card recalled correctly on three separate days, with no failure since, leaves the stack until
FSRS brings it back. The sitting gets shorter as the subject is learned, and the learner is told
how many cards were set aside rather than discovering a shorter stack and wondering.

**Why this priority**: Without it the stack is the same hundred cards every day and the loop is
only half closed. It ranks second because ordering helps even when nothing is set aside.

**Independent Test**: Recall a card correctly on three separate days, open the subject on a fourth,
and verify the card is absent and the screen states one card set aside.

**Acceptance Scenarios**:

1. **Given** a card recalled correctly on three separate days and not yet due, **When** the subject
   is opened, **Then** it is not in the stack and the count of cards set aside says so.
2. **Given** a card recalled correctly on three separate days that is due today, **When** the
   subject is opened, **Then** it is in the stack.
3. **Given** a card at criterion that is then failed, **When** the subject is opened again,
   **Then** it is back in the stack and first in it.
4. **Given** a card short of criterion that is not due, **When** the subject is opened, **Then** it
   is in the stack: a card that is not yet learned is not resting on a due date.
5. **Given** today is the day before the subject's exam, **When** the subject is opened, **Then**
   every unsuspended card is in the stack and nothing is set aside.

### Edge Cases

- **Every card at criterion.** The stack is empty and the screen says the subject is learned and
  names the day the first card returns. It does not serve an empty session.
- **Three correct recalls in one day.** One day, so one day's credit. This is the 26% condition and
  the criterion exists to refuse it.
- **A card first seen today.** Not failed, so not shaky; never-reviewed cards sit in their own band
  and a first sitting is unchanged in content, only reordered.
- **An interrupted session.** Spec 026 stores the arrangement; a resumed session keeps the stack it
  was given. The criterion is applied when a session opens, not while it runs.
- **The exam has passed.** The clamp lifts, FSRS runs free, and the criterion keeps applying. No
  special case.

## Requirements _(mandatory)_

- **FR-144**: System MUST order a subject's stack by prospect rather than by deck order: cards
  whose last review failed first, then cards never reviewed, then cards whose last review
  succeeded, and last cards failed on three or more separate days. Within a band, deck order.
- **FR-145**: System MUST define a card as _at criterion_ when it has been recalled correctly —
  Good or Easy — on three separate days in the learner's own timezone, counting only days after its
  most recent failure. The definition MUST live in SQL beside `card_confidence`, and MUST NOT be
  restated anywhere else.
- **FR-146**: System MUST set a card aside from a subject's stack when it is at criterion and not
  due. A card short of criterion MUST be in the stack whatever its due date.
- **FR-147**: On the day before a subject's exam, in the learner's timezone, System MUST set no
  card aside and MUST serve every unsuspended card in the subject.
- **FR-148**: System MUST state, before the first card, how many cards the stack holds and how many
  were set aside. The entry screen's figure for a subject MUST be the size of the stack that
  subject will serve.

### What this supersedes

- **FR-103** (spec 024): realised here as FR-144, for the ordinary session rather than a crunch
  mode. Its reasoning — order by prospect, never-seen before repeatedly-failed — is unchanged.
- **FR-107, FR-108, FR-109** (spec 024): realised here as FR-145 and FR-146. A correct recall
  already removes a card from the sitting (FR-128's piles); what was missing was the count across
  sittings and the retirement it earns. Retirement remains the system's decision, with no control
  offered for it.
- **FR-028** (spec 001, as amended by spec 023): the scheduled due queue was demoted to the entry
  screen's card count and FR-148 takes that last use. `orderDueQueue` and `mode: 'scheduled'` are
  deleted rather than left unreachable.

## Success Criteria _(mandatory)_

- **SC-040**: Where a subject holds a card failed in an earlier session, the first card of the next
  session for that subject is one of them.
- **SC-041**: A card at criterion and not due is absent from the stack, and the number of cards set
  aside is stated before the first card.
- **SC-042**: A card that fails is in the next session's stack whatever it had banked before.
- **SC-043**: On the day before a subject's exam, the stack holds every unsuspended card in it.
- **SC-044**: The number the entry screen shows for a subject equals the number of cards that
  subject's session serves.

## Out of Scope

The crunch plan, the time budget and its triage (FR-098–FR-102): this feature reduces the stack by
what has been learned, not by the hours available. The exam-day last look (FR-111–FR-120). The
`exam-ready` meter (FR-121–FR-123) and anything that changes what `confident` means — FR-023 stands
and its count will keep falling during the run-up, which is the clamp being honest. FSRS parameters
and the clamp itself.

## Open Questions

None. Three judgement calls are settled in the plan and live in one place each: three days for the
criterion, three separate failed days for the last band, and the day before the exam as the point
where nothing is held back.
