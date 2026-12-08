# Proposal: the session is a pile you sort

**Status**: proposal, pre-spec. Nothing here is built.

**Created**: 2026-12-08, from dogfooding the same day.

**Input**: Three hours of study in the drill section, COMP0066 then COMP0068, start to finish.
The learner's report: nothing showed what had been achieved; the feedback that comes naturally
with physical cards was missing. The physical method being missed — go through the deck, the ones
you knew to the right, the ones you struggled with to the left, then pick up the left pile and
repeat until there is no left pile; and the next day, be smart about which cards go back in the
stack. Two further conclusions from the same sitting: study should be entered by subject, the
global "X cards a day" session is not wanted, and the application feels overengineered.

## The diagnosis: the application was telling the truth

This is not a missing feature. It is a correct report about a mode designed to achieve nothing.

`getSessionSummary()` returns early for a drill, with `readinessDelta: []`, and the code says
exactly why:

> A drill writes history and nothing else (FR-030), so it cannot have moved readiness. Reading
> readiness here anyway would credit the drill with any scheduled review that happened
> meanwhile — on another device, or earlier today — which is the overstatement this summary
> exists to avoid.

So the summary after three hours was a card count and an accuracy percentage, and the one figure
that would have meant _I achieved something_ was deliberately empty — because FR-030 guarantees a
drill moves nothing, and Principle V forbids claiming movement that did not happen.

Two things follow, and the second is the real defect:

1. **Adding a progress meter to drill would be the dishonest fix.** It would report movement that
   the spec guarantees did not occur.
2. **Drill was the wrong thing to study with, and it is the only per-subject thing the home screen
   offers.** Three hours went into the one mode forbidden to learn anything. That is the bug.

## The ritual is right, and it is already in the grade bar

The left-pile/right-pile method is the Leitner system, and it maps onto the four grades that
already exist: Good or Easy to the right, Again or Hard to the left. The sort is not a new
control — it is the grading that has been happening all along, never shown as two piles.

That matters beyond presentation. Rawson's caveat on self-managed flashcards is blunt: when
students decided for themselves when to drop a card, the retrieval benefit on exams disappeared
entirely. A sort derived from whether the card was actually recalled is a performance signal; a
"mark as known" button is a metacognitive guess, and the guess is what destroys the effect. So the
piles must be computed from grades and never chosen — which, conveniently, is less to build.

It is also worth noting that this is the same mechanic already specified for Crunch mode as a
rotation with a criterion (`specs/024-crunch-mode/`). The physical instinct and the evidence
arrived at the same place. Which means Crunch was over-scoped: the rotation belongs in the
ordinary session, not behind a special mode.

## Where the ritual is wrong, and what to do about it

The flaw is the endgame. As the left pile shrinks, the gap between a card and its repeat shrinks
with it: four cards left means seeing each one every four cards, which is the massed condition.
Karpicke & Roediger (2007) rank massed last at both delays tested — 47% at ten minutes and 20% at
two days, _below a single spaced test_. Rawson et al. (2018) measure the same thing directly:
three correct recalls inside one session gave 26% at a week, against 68% for one correct recall in
each of three sessions.

So the most satisfying stretch of the ritual — clearing the last few cards — is the least
productive, and in a three-hour sitting it is where a great deal of the time goes.

**The fix keeps the feedback and drops the grind.** A pass ends when the left pile falls below the
minimum honest lag. What is left carries to the next sitting, by name and number. The pile is
still visibly shrinking — that is the feedback being asked for — but the last five cards are not
ground into the massed condition; they are tomorrow's opening stack.

And "be smart about which cards go back in the stack" needs nothing built. That is FSRS, which
drill was forbidden to consult. It arrives free the moment the session the learner uses is a
scheduling session.

## What the session looks like

- **Entered by subject.** The subject list is ordered nearest exam first, so the top subject is one
  tap from app open and Principle II's "one tap, with no configuration" survives intact. Choosing
  a subject is not configuration; it is the only decision a learner with four subjects has.
- **Two counts on screen throughout**: sorted, and to go. A stack and a proportion, not a
  percentage in a table (Principle II).
- **A pass ends and names the next one**: _19 of 53 going again._ The pile the learner would have
  physically picked up, stated.
- **The session ends** either because the left pile is empty or because it is too small to space
  honestly, and it says which of the two happened.
- **The summary is finally worth reading**: passes made, cards cleared, cards carried to the next
  sitting, and the readiness movement a scheduling session can honestly claim.

## What dies

This is the simplification, and it is a net deletion rather than a trade.

| Out                                                 | Why                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Drill (FR-029, FR-030)                              | The mode that cannot report progress. Its scope picker survives as the subject-and-chapter entry to the real session.                                                                                                                                                                                                          |
| The daily target (FR-042) and `TargetRing`          | "X cards a day" is precisely what is not wanted, and in a shortfall it is a number that only reports failure. The shrinking pile replaces it with feedback inside the session instead of a quota across the day. Principle V _permits_ a daily target; it does not require one, so this is a spec change and not an amendment. |
| The global due queue as the entry point (FR-028)    | Demoted to subject-first, as above.                                                                                                                                                                                                                                                                                            |
| Crunch as a separate mode (`specs/024-crunch-mode`) | Its rotation requirements (FR-104–FR-110) move here and become the ordinary session. What remains there is genuinely exam-specific: the exam-day rule, the triage when the hours cannot cover the stack, and FSRS steps in hours.                                                                                              |
| The seven-day forecast (FR-027)                     | **Candidate, not a recommendation.** It is a planning instrument for a learner who plans, and the dogfooding describes long sittings by subject instead. Worth a decision rather than an assumption.                                                                                                                           |

### What must not die

**The per-exam required pace, in cards per day, on `/readiness`.** Principle I makes it
non-negotiable: _"The learner must always be able to see, per exam, whether the current pace is
enough, stated in cards per day."_ That is the readiness figure, not the home-screen ring. Deleting
the ring and the daily target leaves `subjectPace()` and its honest shortfall intact — and the
shortfall flag is what Crunch mode keys off.

Also staying, and not over-built: the four-grade bar, FSRS and the exam clamp, the grade buffer,
readiness and chapter mastery, the streak, CSV import and its idempotence, the export, and the RLS
that now separates several learners' progress on one deck.

## Was it overengineered?

In parts, and it is worth being specific rather than agreeing wholesale.

Over-built: two study modes where one would do; a daily target, a ring and a seven-day forecast —
three separate instruments for planning, aimed at a learner who in practice sits down with one
subject for three hours; and a global queue that makes the first decision on the learner's behalf
and so hides which subject is being studied.

Not over-built, and worth defending: the exam clamp, the grade buffer that survives a tunnel,
import idempotence, the single SQL definition of "confident", and the honesty discipline that made
this diagnosis possible at all. The reason the missing feedback could be traced to one early
return in one file is that the code refuses to claim things it cannot prove. That property is
why the application is worth simplifying rather than rewriting.

## Spec consequences

- **Spec 001**: FR-028 amended; FR-029 and FR-030 retired; FR-042 retired; FR-043 extended to the
  pile figures. FR-027 pending the decision above.
- **Spec 024 (Crunch)**: FR-104–FR-110 move here. Its exam-day rules, triage and hour-granularity
  FSRS configuration stay. The spec shrinks by roughly a third.
- **Constitution**: probably no amendment. Principle II is satisfied by ordering the subject list
  nearest-exam-first; Principle V already permits an end-of-session summary. An amendment becomes
  necessary only if subject-first entry is judged to breach the one-tap rule.
- **One new consideration**: the deck is now shared by several learners (constitution 2.0.0).
  Removing the global study mode and the daily target is no longer one learner's preference to
  settle — the others get the same home screen. That is a decision to take knowingly.

## Open questions

- **[NEEDS CLARIFICATION]** Keep or cut the seven-day forecast (FR-027)?
- **[NEEDS CLARIFICATION]** Does a subject session draw due cards only, or the whole subject
  including unseen cards? Drawing the whole subject makes every session a crunch, which matches the
  observed behaviour but makes spec 024's triage a dependency of this feature rather than a
  successor to it.
- The minimum honest lag, and the pass size at which a session stops rather than cycles. Judgement
  calls to fix in one place, as `PRACTICAL_DAILY_CEILING` is.
