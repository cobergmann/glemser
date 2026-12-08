# Feature Specification: Piles

**Feature Branch**: `023-piles`

**Created**: 2026-12-08

**Status**: Draft

**Input**: Three hours of drilling two subjects produced no sense of achievement. The method
missed: sort the deck into knew and struggled, pick up the struggled pile, repeat. Study should
be entered by subject; the global "X cards a day" session is not wanted.

## Why

A drill is forbidden to alter scheduling state (FR-030), so `getSessionSummary()` reports no
movement for one — correctly. The feedback vacuum is a property of drill, not of the summary, and
drill is the only per-subject session the entry screen offers. The reasoning and the evidence are
in [`proposal.md`](./proposal.md); this spec does not restate them.

Numbering continues the project's one append-only sequence, in the order specs are written:
spec 001 holds FR-001–FR-046, spec 022 FR-079–FR-094, spec 024 FR-095–FR-127.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Sort the deck into two piles (Priority: P1)

The learner works through a subject. Each graded card lands in one of two piles, decided by the
grade. When the deck is through, the pile that needs another look becomes the next pass, and its
size is stated. This repeats until that pile is empty, or until it is too small to space honestly —
at which point the session stops and says so, and the remainder opens the next session.

**Why this priority**: This is the feature. The shrinking pile is the feedback.

**Independent Test**: Run a session over a 30-card subject, grading a known mix, and verify the
pass sizes shown match the cards graded Again or Hard, that no card repeats inside a pass sooner
than the minimum lag, and that the session's end states its reason.

**Acceptance Scenarios**:

1. **Given** a card is graded Good or Easy, **When** the pass continues, **Then** it counts as
   cleared and is not shown again in that pass.
2. **Given** a card is graded Again or Hard, **When** the pass ends, **Then** it is in the next
   pass, and the next pass's size is stated before it begins.
3. **Given** a pass of four cards remains and the minimum lag is ten, **When** the pass would
   start, **Then** the session ends, says it stopped to avoid massing, and carries the four.
4. **Given** the pile needing another look empties, **When** the session ends, **Then** it says
   the subject is through for this sitting.
5. **Given** a session ends, **When** the summary is shown, **Then** it reports passes made,
   cards cleared, cards carried, and the readiness movement.
6. **Given** a card the learner feels sure of, **When** they look for a way to set it aside,
   **Then** no such control exists — grading it is the only way to sort it.

---

### User Story 2 - Start from a subject (Priority: P2)

The learner opens the application and picks a subject. The list is ordered nearest exam first, so
the subject that matters most is one tap away and the others are two.

**Why this priority**: Without it the feature is reachable only through the queue it replaces.

**Independent Test**: With four subjects and two exam dates set, open the entry screen and verify
the order and that the first subject is one tap from a first card.

**Acceptance Scenarios**:

1. **Given** subjects with exams on the 14th and 15th and two undated, **When** the entry screen
   is shown, **Then** they are listed in that order, undated last.
2. **Given** the entry screen, **When** the learner taps the nearest-exam subject, **Then** a
   session starts with no further configuration.
3. **Given** a session is graded, **When** it is saved, **Then** scheduling state advances per
   FSRS exactly as a scheduled review does.

### Edge Cases

- **A subject smaller than the minimum lag.** The lag becomes the whole pass: every other card
  first, then the repeat.
- **Carry-over meeting new work.** The carried cards open the next session for that subject,
  before anything else.
- **Everything cleared on the first pass.** One pass, stated, and the session ends.
- **Abandoning mid-pass.** Grades already given stand (FR-013); the ungraded cards are offered
  again (FR-032). The carry-over is computed from what was graded.

## Requirements _(mandatory)_

- **FR-128**: System MUST derive the two piles from the grade — Good or Easy cleared, Again or
  Hard going again — and MUST NOT offer any other control for sorting, skipping or retiring a card.
- **FR-129**: System MUST show, throughout a session, how many cards are cleared and how many are
  still to go, as a stack or a proportion.
- **FR-130**: System MUST state the size of the next pass before that pass begins.
- **FR-131**: System MUST NOT re-present a card within a pass until a minimum number of other
  cards have intervened. Where the pass holds fewer, every other card in it MUST intervene.
- **FR-132**: System MUST end a session when the pile going again is empty, or when it is too
  small to satisfy FR-131, and MUST state which of the two ended it.
- **FR-133**: System MUST carry the cards still going again into the next session for that
  subject, and MUST state how many.
- **FR-134**: Within a pile session, FR-018's re-presentation of a card graded Again is subject to
  FR-131: the card returns in a later pass, not immediately.
- **FR-135**: System MUST report, at the end of a session, the passes made, cards cleared, cards
  carried, and the readiness movement.
- **FR-136**: Users MUST be able to start a session for a subject from the entry screen, with
  subjects ordered nearest exam first and the nearest reachable in one tap.
- **FR-137**: System MUST require no configuration to start a session.
- **FR-138**: System MUST advance scheduling state for every pile session exactly as it does for a
  scheduled review.

### What this retires

- **FR-029, FR-030** (drill): retired. Its subject-and-chapter picker becomes this feature's entry.
- **FR-042** (daily target) and `TargetRing`: retired. The pile is the feedback, inside the session
  rather than across the day. Principle V permits a daily target; it does not require one.
- **FR-028** (one tap to the due queue): amended to one tap to the nearest-exam subject.
- **FR-043**: extended by FR-135.
- **Spec 024, FR-104–FR-110** (the crunch rotation): moved here. Spec 024 keeps the exam-day rule,
  the triage, and FSRS steps in hours.

**Unaffected, and must stay**: the per-exam required pace in cards per day on `/readiness`.
Principle I makes it non-negotiable, and it is `subjectPace()`, not the home-screen ring.

## Success Criteria _(mandatory)_

- **SC-032**: Across every pile session in history, no card was presented twice within a pass with
  fewer intervening cards than FR-131 requires — zero exceptions.
- **SC-033**: Every session ends stating its reason, and the carry-over count shown equals the
  cards actually carried.
- **SC-034**: The nearest-exam subject is one tap from app open, and a first card is two.
- **SC-035**: No interface control sorts or retires a card other than grading it.

## Out of Scope

The seven-day forecast's fate (FR-027) — a separate decision; whether a subject session draws only
due cards or the whole subject, which is spec 024's triage question; notifications; any change to
FSRS parameters.

## Open Questions

- **[NEEDS CLARIFICATION]** The minimum lag (FR-131) and the pass size at which a session stops
  rather than cycles. Judgement calls, to live in one place as `PRACTICAL_DAILY_CEILING` does.
- **[NEEDS CLARIFICATION]** The deck is shared by several learners (constitution 2.0.0), so
  retiring the daily target and the global queue changes their entry screen too.
