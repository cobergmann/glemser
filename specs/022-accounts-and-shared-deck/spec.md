# Feature Specification: Accounts and One Shared Deck

**Feature Branch**: `022-accounts-and-shared-deck`

**Created**: 2026-12-08

**Status**: Accepted

**Input**: User description: "I want to introduce users to the application. keep it very simple
with username and password. the main JTBD is just to gate progress of individual users. all will
have access to the same flashcards."

## Context

Glemser was built for one learner. Everything followed from that: Google was the only way in
because there was only one person to let in, and every row in the database carried a
`learner_id`, because the deck was that learner's property as much as their history was.

Introducing other people breaks both halves, and in opposite directions.

Identity has to become something that can be handed over. A Google round-trip cannot be handed
over — it needs an account at a third party, and the person being introduced may not want to
connect one to a revision tool. An address and a password can be written down and given to
someone. So the sign-in screen stops offering Google and offers exactly one form instead.

The deck has to stop being property. The job to be done is to gate **progress**, not content:
everyone sits the same exams off the same weekly CSV, and a model where each account holds its
own copy of the same cards would mean the same file imported five times, five chances for the
copies to drift, and no way to answer "how far through is she" without asking which deck she has.
So cards, subjects and chapters become one deck that every signed-in account reads, and the
`learner_id` stays only where progress lives.

That is a change to the constitution, not a feature built under it. Two of its Technology
Constraints and its opening sentence said otherwise, and FR-034 and FR-035 of spec 001 said
otherwise in the requirements. The amendment is recorded in
[`.specify/memory/constitution.md`](../../.specify/memory/constitution.md) as version 2.0.0, and
the requirements it invalidates are superseded below rather than quietly reinterpreted.

### What it is not

It is not multi-tenancy. There is one deck, and the application has no concept of a second one.
It is not a collaboration feature: no account can see another account's progress, and nothing in
the interface says how many accounts exist. There are no leaderboards, which Principle V forbids
and which a shared deck would otherwise make easy.

### A note on numbering

Functional requirements continue the sequence spec 021 leaves at FR-079, and success criteria
the one it leaves at SC-018. Task ids start at T100, leaving T064–T099 to crunch mode, which was
specified first and will be built after this.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Let someone in without a Google account (Priority: P1)

The owner adds an account in the Supabase dashboard, writes the address and password down, and
gives them to a friend on the same course. The friend opens the application, types both into one
form, and is on the entry screen. Nothing else is asked of them: no provider to choose, no
verification mail to wait for, no profile to fill in.

**Why this priority**: Without it there is no second user, and every other story here is
unreachable. It is also the whole of the user's request.

**Independent Test**: Create an account with a known password, sign in through the form, and
verify the entry screen renders for it.

**Acceptance Scenarios**:

1. **Given** an account exists, **When** its address and password are submitted, **Then** the
   session is established and the learner lands on the page they asked for, or the entry screen.
2. **Given** a wrong password, **When** it is submitted, **Then** the screen says the address and
   password did not match and says nothing about whether the address exists.
3. **Given** an address with no account, **When** it is submitted, **Then** the message is the
   same one as for a wrong password.
4. **Given** an empty field, **When** the form is submitted, **Then** it is refused before any
   request is made to the authentication service.
5. **Given** a learner already signed in, **When** they open the sign-in screen, **Then** they
   are redirected to where they were going.

### User Story 2 - My progress is mine (Priority: P1)

Two people study from the same deck on the same evening. Each sees what _they_ are due, each
streak counts only their own days, each readiness screen reports their own coverage, and neither
can tell from the application that the other exists.

**Why this priority**: This is the gate the request asks for. A shared deck without it would be
worse than no accounts at all, because the first person to grade a card would clear it for
everyone.

**Independent Test**: Grade a card as one account; sign in as a second and verify the card is
still offered as unseen, that the second streak is zero, and that no row of the first account's
history is readable.

**Acceptance Scenarios**:

1. **Given** two accounts and one deck, **When** one grades a card, **Then** the other's queue,
   readiness and streak are unchanged.
2. **Given** a card one account has suspended, **When** the other opens a session, **Then** the
   card is offered to them normally.
3. **Given** a new account that has never studied, **When** it opens the application, **Then**
   every card in the deck is offered as unseen and due, and its readiness reads nothing covered.
4. **Given** an account's review history, **When** another account reads any table or view,
   **Then** none of those rows appear.

### User Story 3 - One deck, imported once (Priority: P2)

The owner imports the Wednesday CSV once. Everyone has the new cards immediately — on their next
page load, not their next import — and nobody else has to be sent a file.

**Why this priority**: It is the reason to share the deck at all rather than copy it. It also
keeps the import's idempotence meaningful: one deck means one `id` space, so a re-import is
still a no-op.

**Independent Test**: Import a file as the curator, then read the queue as a different account
and verify the new cards are in it with no import performed by that account.

**Acceptance Scenarios**:

1. **Given** a curator imports new cards, **When** another account loads its queue, **Then** the
   new cards are offered to it as unseen.
2. **Given** the same file imported twice, **When** the report is read, **Then** every row is
   reported skipped and nothing is added, exactly as before.
3. **Given** a card already graded by one account, **When** the file containing it is imported
   again, **Then** that account's scheduling state and history are untouched.

### User Story 4 - Only one person can change the deck (Priority: P3)

Content is curated. A learner who is not the curator cannot import, cannot edit the deck, and
cannot move an exam date — and the screen says so in a sentence rather than failing.

**Why this priority**: A shared deck that anyone may write to is one accidental upload away from
everyone's revision. The guard matters more than any convenience it costs, and the application
has exactly one person who maintains the deck.

**Independent Test**: As a non-curator, open the import screen and verify the uploader is absent
and explained; then call the import and exam-date actions directly and verify both refuse.

**Acceptance Scenarios**:

1. **Given** a non-curator account, **When** it opens the import screen, **Then** there is no
   uploader and the screen says who maintains the deck.
2. **Given** a non-curator account, **When** the import action is called directly, **Then** it is
   refused and nothing is written.
3. **Given** a non-curator account, **When** it submits an exam date, **Then** it is refused and
   the date is unchanged.
4. **Given** any account, **When** it tries to make itself a curator through the application,
   **Then** there is no path that does so — curation is granted outside the application only.

### Edge Cases

- **A card imported during a session.** The queue is fetched whole when the session opens, so a
  card added mid-session appears in the next one. Unchanged from before; a shared deck only makes
  it likelier.
- **Two accounts grading the same card at the same moment.** Each writes its own
  scheduling row, so there is nothing to contend over. The card itself is never written by a
  grade.
- **A learner with no scheduling row for a card.** Treated as unseen and due now, which is what
  a card imported before an account existed is. The row is created by the first grade.
- **A learner who suspends a card.** Theirs only. The deck's cards carry no state of their own
  any more, which is what makes this true by construction rather than by a filter.
- **Exam dates.** One date per subject, shared by everyone, set by the curator. Stated plainly
  in the interface, because a date that moves someone else's schedule should not look personal.
  The alternative — a date per account — is out of scope and recorded as such below.
- **An account deleted in the dashboard.** Its progress goes with it; the deck does not.
- **An account that has never signed in.** It has no settings row and no progress. Nothing in the
  application needs it to exist until it signs in.
- **Password attempts.** Supabase rate-limits them. The application adds no second mechanism and
  claims no protection of its own.
- **A forgotten password.** Reset in the dashboard by the owner. There is no reset flow in the
  application, and the sign-in screen says where to go.

## Requirements _(mandatory)_

### Functional Requirements

**Identity**

- **FR-080**: System MUST offer exactly one sign-in method in the interface: an email address and
  a password, submitted together as one form. _Supersedes FR-034._
- **FR-081**: System MUST NOT offer registration. Accounts are created outside the application.
- **FR-082**: System MUST give one indistinguishable message for a wrong password, an unknown
  address and a disabled account, and MUST NOT reveal which it was.
- **FR-083**: System MUST create the signed-in account's settings row on first successful
  sign-in, with the default timezone, so the day boundary is defined for it from the first page.
- **FR-084**: System MUST keep the sign-out path as it is: a POST, never reachable by a link.

**One deck**

- **FR-085**: System MUST hold cards, subjects and chapters as one deck, readable in full by
  every signed-in account. _Supersedes FR-035 for content._
- **FR-086**: System MUST scope scheduling state, review history, suspension, flags, the streak
  and the daily target to the signed-in account, with no cross-account visibility. _Supersedes
  FR-035 for progress, which it keeps._
- **FR-087**: System MUST treat a card with no scheduling row for the signed-in account as unseen
  and due, so a card imported before an account existed is offered to it.
- **FR-088**: System MUST keep a card's identity global: one `id` space for the whole deck, so a
  re-import changes nothing for anyone. _Extends FR-003._
- **FR-089**: System MUST NOT let a grade, a suspension or a flag write to the deck's own rows.

**Curation**

- **FR-090**: System MUST permit only a curator to add or change deck content, and MUST enforce
  that at the database rather than in the interface alone.
- **FR-091**: System MUST provide no path by which an account can grant itself curation.
- **FR-092**: System MUST tell a non-curator why importing is unavailable, on the screen that
  would otherwise offer it, rather than failing when they try.
- **FR-093**: System MUST treat an exam date as a property of the shared subject, set by a
  curator and read by everyone, and MUST say on the settings screen that it is shared.
- **FR-094**: System MUST keep the export unchanged in shape: the signed-in account's own
  progress and history, over the deck's cards, re-importable as before.

### Key Entities

- **Deck**: subjects, chapters and cards. One of each, owned by nobody, written only by a
  curator. Carries no per-learner state at all.
- **Progress**: one scheduling row per account per card, plus that account's review history,
  settings and the views derived from them. Carries `learner_id`; RLS is the only gate.
- **Curator**: an account listed as permitted to write the deck. Granted in the database, never
  in the application.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-019**: A person given an address and a password reaches the entry screen in one screen and
  one submission, with no third-party account and no mail.
- **SC-020**: Two accounts studying the same deck on the same day see queues, streaks and
  readiness figures that are entirely independent, demonstrated by test rather than by argument.
- **SC-021**: A card imported once is offered to every account without any of them importing
  anything.
- **SC-022**: No account can read another account's progress, and no non-curator can write the
  deck, both enforced by policy and proven against the database.
- **SC-023**: The constitution and the README describe the application as it is after this
  change, including how an account and a curator are created.

## Assumptions

- Everyone using the application sits the same exams from the same deck. A shared exam date is
  therefore a fact about the timetable, not a preference.
- The number of accounts is small — tens at most — and they are created by hand by the owner.
- Supabase's email provider is enabled with confirmations off, so a dashboard-created account can
  sign in at once. This is a dashboard setting, not something this repository can hold.
- The existing deck belongs to one account today. The migration refuses to run rather than
  merging two decks it cannot choose between.

## Out of Scope

- Self-service sign-up, invitations, and any form that creates an account.
- A password reset flow in the application.
- An exam date per account. Everyone here sits the same exam; if that stops being true this is
  the first thing to revisit, and it is a schema change rather than a setting.
- Any role beyond curator, and any interface for granting one.
- Google sign-in, which this feature removes. The accounts it created keep working — their
  addresses are already in `auth.users` and a password is added in the dashboard.
- Seeing anything about another learner, including that they exist.
