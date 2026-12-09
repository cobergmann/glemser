# Feature Specification: Session resume

**Feature Branch**: `026-session-resume`

**Created**: 2026-12-09

**Status**: Draft

**Input**: "If I am in a session and close the app or reload the page, the state of the session is
not saved and I have to start all over again." Coming back to the physical flashcard analogy, the
expectation is that the session continues where it was left.

## Why

Grades are not lost today — the buffer flushes each one and a beacon drains it when the page goes
away (FR-031). What is lost is the arrangement: the pass, its two piles, and the position in it all
live in React state and die with the page.

FR-032 already requires a session to be resumable, and spec 001's contract explained why nothing
needed storing: the due queue is derived from `due`, so a card already graded has left today's
window. Spec 023 made a session a subject (FR-136), and `orderSubjectQueue` draws every unsuspended
card in the subject regardless of due date — correctly, for a sitting that means to walk the lot.
The resume property FR-032 relied on went with that change. This spec restores it by storing the
arrangement rather than re-deriving it.

A desk does not reshuffle itself while nobody is looking. Rebuilding the session from the day's
grades would hand back a fresh pile minus what was cleared; that is a different sitting, not the
one that was interrupted.

Numbering continues the project's one append-only sequence: spec 001 holds FR-001–FR-046, spec 022
FR-079–FR-094, spec 023 FR-128–FR-138, spec 024 FR-095–FR-127.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Pick the session back up (Priority: P1)

The learner is partway through a subject when the phone rings, the tab is closed, or the train goes
into a tunnel and the page reloads. Reopening the subject puts them on the card they were looking
at, in the pass they were in, with both piles as they stood.

**Why this priority**: This is the feature. Without it an interrupted sitting is lost work.

**Independent Test**: Grade fifteen cards of a thirty-card subject, reload the page, and verify the
next card, the pass number and the pile counts are the ones left behind.

**Acceptance Scenarios**:

1. **Given** a session with fifteen of thirty cards graded, **When** the page is reloaded,
   **Then** the sixteenth card is shown, with the pass number and pile counts unchanged.
2. **Given** a session on its third pass, **When** the app is closed and reopened, **Then** the
   session resumes on the third pass, holding the cards that pass was working.
3. **Given** a session is resumed, **When** it ends, **Then** no card graded before the
   interruption is presented for grading again.
4. **Given** a session on a phone, **When** the learner opens the same subject on a desktop,
   **Then** the position is the one the phone left.
5. **Given** a session left unfinished yesterday, **When** the subject is opened today, **Then** a
   new session starts and yesterday's position is discarded.
6. **Given** a session was interrupted twice, **When** the summary is shown, **Then** the readiness
   movement is measured from where the learner stood when the session first opened.

### Edge Cases

- **A grade the server rejects.** The position is written with the grade, so a grade that was not
  stored leaves the position where it was. The card is offered again, which is the honest outcome:
  as far as the deck is concerned it was never graded.
- **A card that leaves the deck mid-session.** Suspended on another device, or dropped by a
  curator's re-import. The stored pass holds card ids, so such a card is simply absent when the
  pass is rebuilt and the pass is one card shorter. No repair, no message.
- **A resumed pass shorter than the minimum lag.** It runs. A resumed pass is an opening pass, and
  FR-131's fallback already governs one smaller than the lag.
- **Two devices open at once.** Each grade overwrites the position, so the last card graded wins.
  Nothing is corrupted; the other device is simply behind.
- **An interruption between two passes.** The pass boundary screen is a position like any other:
  resume shows it again, with the pile still to pick up.
- **A subject opened and left without grading anything.** Not a sitting, so there is nothing to
  resume: the next open assembles the queue afresh. This matters because the session is stored on
  open, to measure the baseline before the sitting moves it — and resuming that would pin the
  queue as it stood when the page was merely visited, shutting out a card put back in the queue
  from `/settings` in between. A later pass with nothing graded in it yet is not this case: the
  passes before it did the work.

## Requirements _(mandatory)_

- **FR-139**: System MUST resume an interrupted session for a subject at the card the learner left,
  with the pass number and both piles as they stood. A session in which nothing has been graded
  MUST NOT be resumed, so that opening a subject never fixes the cards a later session will offer.
- **FR-140**: System MUST record the session position in the same write that records the grade, so
  that a stored grade and a stored position cannot disagree.
- **FR-141**: A stored session MUST belong to the local day it was worked. A position from an
  earlier day MUST be discarded and replaced rather than resumed.
- **FR-142**: A learner's stored session MUST be the same across their devices.
- **FR-143**: System MUST snapshot the readiness baseline when a session opens and store it with
  the session, and the end-of-session summary MUST report movement against that snapshot however
  many times the session was interrupted.

### What this amends

- **FR-032**: satisfied for a subject session by stored position rather than by derivation. The
  contract note in spec 001 that resume "needs no stored session" is superseded for
  `mode: 'subject'`; it still holds for `mode: 'scheduled'`.
- **FR-043, FR-135**: unchanged in what they report. The baseline they compare against moves from
  the browser into the stored session, which also removes the one figure on the summary screen a
  learner could previously tamper with.

## Success Criteria _(mandatory)_

- **SC-036**: A session interrupted at any card and reopened presents that same card, with the same
  pass number and the same pile counts.
- **SC-037**: No card is presented for grading twice as a result of an interruption.
- **SC-038**: A session interrupted any number of times reports the same readiness movement as the
  same session run without interruption.
- **SC-039**: Resuming adds no request per card: the position is written with the grade that is
  already being sent.

## Out of Scope

Offline study (the constitution forbids it): a position that fails to write while offline is lost,
and the grades it was written with are not. Resuming the `scheduled` queue, which needs nothing.
Any change to FSRS, the exam clamp, pass logic or the minimum lag. Carrying a session across a
change of subject — a session is a subject (FR-136), so each subject holds its own.

## Open Questions

None. The five decisions this feature turns on — write per grade, the database as the source of
truth, one session per learner per subject, a new day overwrites the old, and the baseline stored
with the session — were settled before the spec was written.
