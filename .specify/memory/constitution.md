# Glemser Constitution

Glemser is a spaced-repetition flashcard application for a small group of learners
sitting the same four UCL COMP exams from the same deck. It exists to make those exams go
well. Everything below is written to keep that purpose from being diluted by features that
merely look useful.

Content is shared and progress is personal. There is one deck, maintained by one curator;
each learner's schedule, history and figures are their own and are visible to nobody else.
Where this document says "the learner", it means the one signed in.

## Core Principles

### I. Exam Outcomes First (NON-NEGOTIABLE)

Every scheduling decision serves the next exam, not an abstract retention curve.

- Each subject carries an exam date. No review may ever be scheduled after its
  subject's exam date.
- When several subjects have cards due, the subject with the nearest exam is served
  first.
- The learner must always be able to see, per exam, whether the current pace is enough,
  stated in cards per day.
- A feature that improves long-term retention at the cost of exam-day coverage loses.

### II. A Physical Stack, Not a Database

The application replaces a stack of cards on a desk, so it must answer a stack's
questions at a glance: how much is cleared, how much lies ahead.

- Starting a session takes one tap from app open, with no configuration.
- Grading is reachable one-handed on a phone.
- Any screen that shows counts shows them as a stack or a proportion, never only as a
  number in a table.

### III. Evidence-Based Scheduling

- FSRS is the scheduler. It is used through a reference implementation, never
  reimplemented or "improved" by hand.
- The only permitted deviation from FSRS output is the exam clamp in Principle I. It is
  bounded, applied at one place in the code, and explainable to the learner in one
  sentence.
- Grade inputs match FSRS's own rating scale (Again / Hard / Good / Easy). No bespoke
  grade vocabulary.

### IV. Simplicity and YAGNI (NON-NEGOTIABLE)

- If it is not in the active spec, it is not built.
- Motivation features are limited to those named in the spec. Any addition requires a
  constitution amendment, not a commit.
- No new third-party service may be introduced beyond those named under Technology
  Constraints.
- Prefer deleting a feature to adding a setting that configures it.

### V. Honest Feedback, No Dark Patterns

- The real backlog is always shown, including when it is discouraging.
- Progress may never be overstated: a card is "confident" only by the spec's definition.
- Permitted motivation: streak, daily target, end-of-session summary, chapter mastery.
- Forbidden: guilt messaging, lives or hearts, artificial scarcity, leaderboards,
  anything that pressures the learner to open the app rather than to learn.

### VI. Data In, Data Out

- CSV import is the only way cards enter the system. The application never authors
  content.
- Imports are idempotent: importing the same file twice changes nothing.
- The deck is imported once, for everyone. Only a curator may write it, and curation is
  granted in the database rather than through the application.
- A learner's schedule, history, suspensions and flags are theirs alone. No learner may
  read another's, and nothing in the interface reveals that another exists.
- Review history is the learner's asset. It is exportable, and it survives schema
  changes through migration, never through a reset.

## Technology Constraints

- **Frontend**: TypeScript, Next.js (App Router), React. Installable PWA.
- **Hosting**: Vercel.
- **Data and auth**: Supabase (Postgres, Row Level Security, Supabase Auth with an email
  address and a password as the only sign-in method). Accounts are created out of band, in
  the Supabase dashboard; the application has no registration.
- **Scheduler**: a maintained FSRS library for TypeScript.
- **Connectivity**: the application is online-first. It does not provide offline study.
  It must, however, not lose a grade to a brief connectivity drop (see spec FR-031).
- Introducing any other hosted service, database, analytics tool or auth provider is a
  constitution amendment.

## Development Workflow

- **Branch before editing.** Work moves to its own `NNN-slug` branch before the first
  file is changed, specs included. People and agent sessions work this repository at the
  same time, and a second piece of work committed onto someone else's branch mixes two
  features into one review and leaves neither of them revertible on its own. Check which
  branch you are on before the first edit, not after it.
- **Spec first.** No implementation code is written before `spec.md`, `plan.md` and
  `tasks.md` exist for the feature and all `[NEEDS CLARIFICATION]` markers blocking that
  work are resolved.
- **Docs in the same change.** A change that alters setup steps, environment variables,
  scripts, commands, features or stated limitations updates the README and any other
  contributor doc in the same pull request. When nothing needs changing, the pull request
  says so explicitly.
- **Row Level Security** is enabled on every table, with its policies committed alongside
  the table: a learner's own rows for the tables that hold progress, read-for-all and
  curator-write for the tables that hold the deck.
- **Scheduler tests are mandatory.** The exam clamp, queue ordering and import idempotence
  have tests before they have implementations.
- Every pull request names the principles it touches and justifies any added complexity
  against Principle IV.

## Governance

This constitution supersedes convenience, habit and preference. Amendments require a
version bump, a one-line rationale recorded here, and an update to any spec that the
amendment invalidates. Complexity that cannot be justified against Principle IV is
removed rather than documented.

### Amendments

- **2.1.0 (2026-12-08)** — Branch before editing. Two sessions edited the repository on
  `022-accounts-and-shared-deck` at once, and one session's work landed under the other's
  branch. The rule was habit until it failed; it is now written down.
- **2.0.0 (2026-12-08)** — Several learners, one deck. The application was written for one
  learner, which made Google the only sign-in method and made every row that learner's
  property. Both had to change at once to let other people onto the same exams: identity
  became an address and a password, which can be handed to someone, and the deck stopped
  carrying `learner_id` so that progress alone is gated. Supersedes FR-034 and FR-035 of
  spec 001; specified in `specs/022-accounts-and-shared-deck/`.

**Version**: 2.1.0 | **Ratified**: 2026-11-13 | **Last Amended**: 2026-12-08
