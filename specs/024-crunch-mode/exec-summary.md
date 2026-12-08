# Crunch mode — executive summary

**Status**: pre-spec. This is the case for the feature and the methodology behind it, written
so that `spec.md` can be argued from evidence rather than from instinct. Nothing here is built.

## The problem

Glemser assumes a learner who starts early. Its scheduler is built around that assumption: FSRS
picks intervals in days, the exam date caps them, and `/readiness` reports the cards-a-day each
exam demands. The mode works beautifully for someone eight weeks out.

It has nothing useful to say to the far more common student — the one who notices on Sunday that
Thursday is the exam. For that learner the required pace is already above
`PRACTICAL_DAILY_CEILING`, every card is due at once, and FSRS's day-granularity intervals are
too coarse to schedule anything at all. The application's honest answer today is a number that
says _you have already lost_, plus a drill that walks the stack once in chapter order and
deliberately changes nothing (FR-030).

That answer is wrong, and the learner's own experience is the evidence: a good mark is reachable
from a standing start with heavy flashcard iteration in the final week. The literature agrees,
and — more usefully — it is specific about _how_ those final days should be spent. Most of what
a student does by hand in that week is close to the worst available use of the time.

**Crunch mode is the scheduler for a horizon measured in hours.**

## The theory

### 1. A short horizon shortens the gap. It does not abolish it.

The intuition behind cramming is that spacing is a luxury for people with time. The evidence says
the opposite: spacing is not a long-horizon technique, it is a _proportional_ one. Cepeda et al.
(2008) mapped gap against retention interval and found the optimal gap scales with the delay —
roughly 20–40% of the delay at a one-week test, falling to 5–10% at a year. The ratio is not
constant and the curve is non-monotonic, but the direction is unambiguous: a nearer test wants
_shorter_ gaps, not zero gaps.

Cepeda et al.'s 2006 meta-analysis (254 studies) found no retention interval, however short, at
which massing beat spacing — including intervals under a minute.

So the correct response to "the exam is in 60 hours" is not to abandon the scheduler. It is to
divide by twenty-four.

### 2. Massed repetition is the worst thing you can do, even for a test ten minutes away.

This is the single most actionable finding, and it is the exact behaviour a student falls into
unaided. Karpicke & Roediger (2007, Experiment 1) compared schedules of three retrieval attempts
per item and tested either 10 minutes or 2 days later:

| Schedule (lags in intervening items) | Recall at 10 min | Recall at 2 days |
| ------------------------------------ | ---------------- | ---------------- |
| Massed (0, 0, 0)                     | **47%**          | **20%**          |
| Expanding (1, 5, 9)                  | **71%**          | 33%              |
| Equal (5, 5, 5)                      | 62%              | **45%**          |
| One test only, immediate (1)         | 65%              | 22%              |
| One test only, delayed (5)           | 57%              | 30%              |

Massed repeated testing came last at _both_ delays — beaten by a single spaced test, at a third
of the work. Reviewing a card three times in a row is not a shortcut to the same place; it is a
worse outcome for more effort.

### 3. The right shape of the schedule depends on how far away the exam is.

The same table carries the second finding. With the test 10 minutes out, the expanding schedule
won (71% vs 62%). With it 2 days out, the ranking inverted and equal spacing won (45% vs 33%).
Experiment 2 replicated this with feedback (90% vs 87% at 10 min; 60% vs 49% at 2 days).

Karpicke & Roediger attribute the long-horizon advantage to the _lag of the first retrieval_: a
delayed first test is harder, and difficulty is what buys durability. An expanding schedule
starts easy, which is why it reads well immediately and fades by Wednesday.

For a cram mode this is a gift, because it makes the schedule's shape a function of one input the
app already knows. Exam tonight: expand. Exam Thursday: space evenly, and delay the first look.

### 4. Three correct recalls, in three sittings — not three in one.

Rawson, Dunlosky and colleagues' work on _successive relearning_ — practise to a criterion of
correct recalls, then relearn across sessions — raised real course exam scores by about a letter
grade (Rawson, Dunlosky & Sciartelli, 2013). The criterion that line of work settles on is three
correct recalls, and the spacing of those three is what does the work:

> One-week retention was 68% when items were recalled correctly once in each of three spaced
> sessions, versus 26% when recalled three times within a single session. (Rawson et al., 2018)

Same number of successful retrievals; two and a half times the retention. This is the strongest
argument in the literature for structuring the final week as _sessions_ rather than as hours.

### 5. The learner must not decide when a card is finished.

Karpicke & Roediger (2008) established that once an item can be recalled, further _retrieval_
still adds learning while further _study_ adds none. The practical corollary is a dropout rule —
and the critical caveat is who owns it:

> When students used the flashcard program and made their own decisions (e.g. they could decide
> when to drop cards from the deck), there was no benefit of retrieval on exam performance.

Learners drop cards the moment recall feels fluent, which is exactly when the retrieval that
matters is still available. **The dropout decision belongs to the application.** This is the
clearest product rule in the whole body of evidence, and the current drill mode — where the
learner picks the scope and the stopping point — gets it backwards.

### 6. Sleep in at least one of the gaps.

Mazza et al. (2016) found that interleaving sleep between two learning sessions roughly halved
the relearning needed and improved retention at one week and six months. The weakest-performing
sleepers still relearned faster than the best-performing wakers. (Small sample, paired associates,
the two groups trained at different times of day, and a later replication supported the retention
effect more clearly than the relearning one — so treat the magnitude as indicative.)

Even discounted, it points one way: four 40-minute sessions across two days beat one four-hour
night, and the mode should plan for the night rather than compete with it.

### 7. With a fixed budget, the hardest cards are a trap.

Nelson & Leonesio's (1988) "labour in vain" effect: large increases in study time on hard items
bought almost no improvement. Metcalfe & Kornell's region-of-proximal-learning model is the
constructive version — allocate to the easiest not-yet-known items, and stop when the judged rate
of learning approaches zero.

Rohrer & Taylor (2006) close the other end: overlearning — extra practice past competence — had
no measurable effect on retention at one or four weeks.

Together they define the triage rule. In a hard budget, breadth beats depth, and the cards that
are nearly known beat the cards that are nowhere. Which means the honest version of this feature
has to be willing to say: _these 200 cards, I am not going to show you._

### What the evidence does not say

None of these studies is a flashcard app, a COMP exam, or a week long. They are mostly
paired-associate word learning in a lab, with retention intervals of minutes to days. No
published study tests the specific thing being built here. The strongest claim available is that
the _mechanisms_ are well-replicated and point consistently in one direction; the strongest claim
**not** available is a predicted mark. The mode should be built on the mechanisms and should not
quote a number at the learner.

And the cost is real. Cramming is optimised for Thursday. Most of it will be gone by March, and
the application should say so once, plainly, rather than pretend otherwise.

## The feature

### Entry: the shortfall already knows

`subjectPace()` already computes `shortfall` — the required pace exceeds what a person can do.
Today that flag only produces an honest sentence. In Crunch mode it becomes the trigger: when a
subject is in shortfall, or the exam is inside 72 hours, the home screen offers Crunch instead of
a scheduled session. No new state, no new setting, one tap (Principle II).

### Setup: two facts, both defaulted

- **When** the exam is — to the hour. The schema holds a date only; Crunch needs a time, because
  on the final day the whole schedule lives inside it. This is the one unavoidable migration.
- **How long** the learner can give it. Defaulted from the hours remaining, overridable in one tap.

From those, the mode plans and states a session timetable — _four sittings before Thursday's exam:
tonight 19:30, tomorrow 08:00, 13:30 and 21:00_ — with a night inside it, by construction (§6).

The hours it counts run out at the **end of the day before the exam**, not at the exam itself. The
exam day is not a learning day; see below.

### Triage, stated out loud

Budget divided by observed seconds-per-card gives the number of cards reachable — budget measured
to the end of the day before the exam, which makes the triage harsher and more honest. If it is fewer
than the stack — it will be — the mode chooses, by §7: cards with some history and a near miss
first, never-seen cards next, and the cards that have been failed repeatedly last. Then it says
what it left out, and how many (Principle V). A cram that silently drops two chapters is a cram
that loses two chapters' marks on exam day without warning.

### The session loop: a rotation, not a queue

The existing `StudySession` runner is reused unchanged; what changes is the shape of the queue.
A Crunch queue is a **rotation**: a card re-enters it after a lag measured in intervening cards,
and leaves only at criterion. Three rules govern it, each one of the findings above:

- **Lag, never zero.** A card never reappears immediately. (§2)
- **Lag shape from the horizon.** Expanding lags inside the last few hours; equal lags, with the
  first look delayed, when the exam is more than a day out. (§3)
- **Criterion is three correct recalls in three different sittings, and the app owns it.** A card
  that hits criterion within one sitting is not finished; it comes back tomorrow morning. The
  learner cannot retire it. (§4, §5)

One large rotation per subject, not a stack split into chapters — Kornell (2009) found one large
stack beat four small ones, because small stacks are how spacing gets squeezed out.

### Scheduling: still FSRS, with the horizon in hours

This is the part that keeps Principle III intact. Crunch is not a second scheduler. The installed
`ts-fsrs` v6 already exposes everything needed as configuration:

- `learningSteps` / `relearningSteps` accept minute and hour units (`'40m'`, `'6h'`), so the
  between-sitting gaps of §1 are FSRS's own steps, derived as a fraction of hours-to-exam.
- `graduatingInterval` keeps a card in learning rather than letting it graduate to a day-granular
  review that would land after the exam.
- `allowModelOverride: false` stops the model's longer natural intervals from overriding those
  steps — it defaults to `true` on FSRS-7 and must be turned off here.
- `desiredRetention` raised above 0.9: in the final days the cost of forgetting a card is no
  longer amortised over a lifetime of reviews, it is a mark.
- `maximumInterval` is the exam clamp, and already works exactly as needed.

So the only deviation from FSRS output remains the clamp in Principle I. Everything else is FSRS
being asked a question in hours instead of days.

### The exam day is not a learning day

No sitting is ever placed on the exam day. What the exam morning holds is a **last look**: a
capped pass over the cards that were still shaky last night, with its length stated before it
starts. It is deliberately not a study session.

- It shows **nothing the learner has never seen**. A first encounter forty minutes before an exam
  is labour in vain with a deadline attached — there is no retrieval route to strengthen (§7).
- It **changes no schedule**. This one is a real trap in the current code: `examMaximumInterval()`
  returns `null` the moment the exam day begins, so FSRS runs unconstrained — a card graded Easy at
  08:00, off a cram-inflated stability, could be thrown months out on the strength of a panicked
  morning. The last look must write to history only and leave `card_states` alone, which is exactly
  the mechanism drill already uses (FR-030).
- It **does not count toward criterion** and cannot move the exam-ready figure. Criterion is a
  claim about work done with spacing between the attempts, and a morning-of pass has none.
- A card that **fails is not chased**. The answer is shown and the pass moves on. FR-018's
  re-presentation is suspended here.
- It can be **abandoned halfway** with no penalty. The learner has somewhere to be.

This rule also closes a hole the original spec had to document: SC-002 exempted reviews taken
inside the final 24 hours, because FSRS's one-day minimum interval necessarily carried them past
the exam. If no exam-day review touches scheduling state, the exemption can be withdrawn.

One consequence worth stating, because the December deck has exactly this shape: the rule is **per
subject, not per day**. With COMP0066 on the 14th and COMP0068 on the 15th, the morning of the 14th
is a last look for COMP0066 and nothing else — and once that exam has started, the rest of the 14th
is COMP0068's final crunch day.

### Readiness: a second meter, honestly named

`confident` means an interval of 21 days or more with no recent lapse (FR-023). A card crammed
three days before an exam cannot reach that — the clamp caps its interval at three days, by
design. The existing meter is therefore structurally incapable of moving during a crunch, and
loosening its definition to make it move would be the exact dishonesty Principle V forbids.

So Crunch reports a second, separately named figure: **exam-ready** — criterion met, with the last
correct recall in a different sitting from the first. Two meters, two claims, neither borrowing
the other's credibility.

### After the exam

Nothing to unwind. `examMaximumInterval()` already returns `null` once the exam day begins, so
FSRS runs free again, and the cram leaves real revlog rows for it to work from. The mode's closing
screen says the true thing once: _this was built for Thursday; you will lose most of it, and
normal reviews resume tomorrow._

## What it is not

- **Not a new scheduler.** If it cannot be expressed as FSRS configuration plus the existing
  clamp, it does not ship (Principle III).
- **Not a setting.** No "cram intensity" slider. The horizon and the budget are the only inputs,
  and both are defaulted (Principle IV).
- **Not a pressure device.** No countdown that gets redder, no "400 cards left!" Honest triage is
  permitted and required; guilt is forbidden (Principle V).

## Friction to resolve before `spec.md`

1. **Crunch should replace drill, not join it.** Drill is cramming without a method: learner-chosen
   scope, learner-chosen stopping point, no scheduling effect — the three things the evidence says
   are wrong. Keeping both is a Principle IV violation that would need justifying; deleting drill
   is what Principle IV actually asks for. Drill's scope picker survives as Crunch's triage input.
   FR-029 and FR-030 are retired by this change.
2. **Exam time, not exam date.** A schema migration and a change to `examMaximumInterval()`, whose
   one-day floor becomes an hours floor. SC-002 documents the current limit; this removes it.
3. **A constitution amendment is probably required.** Principle I is satisfied — nothing is
   scheduled past the exam. But FR-023's single definition of readiness is not, and
   "exam-ready" is a second claim about progress, which Principle V governs.
4. **Verification.** One learner, four exams: no A/B is available and none should be implied. What
   can be measured in-app is the share of reachable cards that reached criterion before the exam,
   and first-pass recall in the last look. Those are process measures. Say so.

## Sources

- [Cepeda, Vul, Rohrer, Wixted & Pashler (2008), _Spacing effects in learning: a temporal ridgeline of optimal retention_](https://pubmed.ncbi.nlm.nih.gov/19076480/)
- [Cepeda, Pashler, Vul, Wixted & Rohrer (2006), _Distributed practice in verbal recall tasks: a review and quantitative synthesis_](https://augmentingcognition.com/assets/Cepeda2006.pdf)
- [Karpicke & Roediger (2007), _Expanding retrieval practice promotes short-term retention, but equally spaced retrieval enhances long-term retention_](https://learninglab.psych.purdue.edu/downloads/2007/2007_Karpicke_Roediger_JEPLMC.pdf)
- [Karpicke & Roediger (2008), _The critical importance of retrieval for learning_](https://pubmed.ncbi.nlm.nih.gov/18276894/)
- [Dunlosky, Greve, Badali, Wissman & Rawson, on successive relearning](https://www.unh.edu/teaching-learning-resource-hub/sites/default/files/media/2023-06/itow-successive-relearning-dunlosky-greve-badali-wissman-rawson.pdf) and [Retrieval Practice, _Push beyond "one and done"_](https://www.retrievalpractice.org/archive/2018/successive-relearning)
- [Kornell (2009), _Optimising learning using flashcards: spacing is more effective than cramming_](https://www.bohrium.com/paper-details/optimising-learning-using-flashcards-spacing-is-more-effective-than-cramming/811875016751710209-6485)
- [Mazza, Gerbier, Gustin, Kasielke, Koenig, Toppino & Magnin (2016), _Relearn faster and retain longer: along with practice, sleep makes perfect_](https://www.psychologicalscience.org/news/releases/sleep-makes-relearning-faster-and-longer-lasting.html)
- [Metcalfe & Kornell (2005), _A region of proximal learning model of study time allocation_](https://psychology.columbia.edu/sites/default/files/2016-11/Metcalfe.Kornell.2005_0.pdf)
- [Rohrer & Taylor (2006), _The effects of overlearning and distributed practice on the retention of mathematics knowledge_](https://digitalcommons.usf.edu/psy_facpub/1770/)
