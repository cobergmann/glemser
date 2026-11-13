import { describe, expect, it } from 'vitest'
import {
  Grades,
  examMaximumInterval,
  hydrateFsrsCard,
  newCardState,
  reviewCard,
} from '@/lib/scheduler/scheduler'
import { startOfLocalDay } from '@/lib/day'

const TZ = 'Europe/London'
const NOW = new Date('2026-11-14T09:00:00.000Z')

// A card with a long natural interval, so a cap has something to bite on.
async function maturedCard() {
  let fsrsCard = await newCardState(new Date('2026-06-01T09:00:00.000Z'))
  let at = new Date('2026-06-01T09:00:00.000Z')
  for (let i = 0; i < 4; i += 1) {
    const result = await reviewCard({
      fsrsCard,
      grade: Grades.Good,
      now: at,
      examDate: null,
      timeZone: TZ,
    })
    fsrsCard = result.fsrsCard
    at = result.dueAt
  }
  return fsrsCard
}

describe('examMaximumInterval', () => {
  it('is null when the subject has no exam date', () => {
    expect(examMaximumInterval(NOW, null, TZ)).toBeNull()
  })

  it('is the whole days remaining until the exam day starts', () => {
    expect(examMaximumInterval(NOW, '2026-12-14', TZ)).toBe(29)
  })

  it('never drops below one day, even hours before the exam', () => {
    const eveningBefore = new Date('2026-12-13T22:00:00.000Z')
    expect(examMaximumInterval(eveningBefore, '2026-12-14', TZ)).toBe(1)
  })

  it('is null once the exam day has started, so FSRS runs uncapped again', () => {
    const examMorning = new Date('2026-12-14T08:00:00.000Z')
    expect(examMaximumInterval(examMorning, '2026-12-14', TZ)).toBeNull()
    const afterwards = new Date('2026-12-20T08:00:00.000Z')
    expect(examMaximumInterval(afterwards, '2026-12-14', TZ)).toBeNull()
  })
})

describe('the exam clamp', () => {
  it('leaves FSRS alone when there is no exam date', async () => {
    const fsrsCard = await maturedCard()
    const result = await reviewCard({
      fsrsCard,
      grade: Grades.Good,
      now: NOW,
      examDate: null,
      timeZone: TZ,
    })
    expect(result.clamped).toBe(false)
    expect(result.scheduledDays).toBeGreaterThan(30)
  })

  it('leaves FSRS alone when the exam is further away than the natural interval', async () => {
    const fsrsCard = await maturedCard()
    const uncapped = await reviewCard({
      fsrsCard,
      grade: Grades.Good,
      now: NOW,
      examDate: null,
      timeZone: TZ,
    })
    const distantExam = await reviewCard({
      fsrsCard,
      grade: Grades.Good,
      now: NOW,
      examDate: '2032-01-01',
      timeZone: TZ,
    })
    expect(distantExam.scheduledDays).toBeCloseTo(uncapped.scheduledDays, 6)
    expect(distantExam.clamped).toBe(false)
  })

  it('shortens the interval so the review lands before the exam', async () => {
    const fsrsCard = await maturedCard()
    const result = await reviewCard({
      fsrsCard,
      grade: Grades.Good,
      now: NOW,
      examDate: '2026-11-19',
      timeZone: TZ,
    })
    expect(result.clamped).toBe(true)
    expect(result.scheduledDays).toBeLessThanOrEqual(5)
    expect(result.dueAt.getTime()).toBeLessThanOrEqual(startOfLocalDay('2026-11-19', TZ).getTime())
  })

  it('never schedules a review in the past or on the same instant', async () => {
    const fsrsCard = await maturedCard()
    for (const examDate of ['2026-11-15', '2026-11-16', '2026-11-20', '2026-12-14']) {
      const result = await reviewCard({
        fsrsCard,
        grade: Grades.Good,
        now: NOW,
        examDate,
        timeZone: TZ,
      })
      expect(result.scheduledDays).toBeGreaterThanOrEqual(1)
      expect(result.dueAt.getTime()).toBeGreaterThan(NOW.getTime())
    }
  })

  it('applies the one-day floor when the exam is hours away', async () => {
    const fsrsCard = await maturedCard()
    const eveningBefore = new Date('2026-12-13T22:00:00.000Z')
    const result = await reviewCard({
      fsrsCard,
      grade: Grades.Good,
      now: eveningBefore,
      examDate: '2026-12-14',
      timeZone: TZ,
    })
    expect(result.scheduledDays).toBe(1)
  })

  it('stops clamping once the exam has happened', async () => {
    const fsrsCard = await maturedCard()
    const afterwards = new Date('2026-12-20T09:00:00.000Z')
    const result = await reviewCard({
      fsrsCard,
      grade: Grades.Good,
      now: afterwards,
      examDate: '2026-12-14',
      timeZone: TZ,
    })
    expect(result.clamped).toBe(false)
    expect(result.scheduledDays).toBeGreaterThan(30)
  })
})

describe('grades', () => {
  it('maps onto the four FSRS ratings', () => {
    expect(Grades).toEqual({ Again: 1, Hard: 2, Good: 3, Easy: 4 })
  })

  it('asks for a re-present in the same session only for Again', async () => {
    const fsrsCard = await maturedCard()
    const results = await Promise.all(
      [Grades.Again, Grades.Hard, Grades.Good, Grades.Easy].map((grade) =>
        reviewCard({ fsrsCard, grade, now: NOW, examDate: null, timeZone: TZ }),
      ),
    )
    expect(results.map((r) => r.repeatInSession)).toEqual([true, false, false, false])
  })

  it('counts a lapse when the learner did not know the card', async () => {
    const fsrsCard = await maturedCard()
    const result = await reviewCard({
      fsrsCard,
      grade: Grades.Again,
      now: NOW,
      examDate: null,
      timeZone: TZ,
    })
    expect(result.lapses).toBe(1)
    expect(result.lastGrade).toBe(Grades.Again)
  })
})

describe('storage round trip', () => {
  // ts-fsrs rejects a card whose Date fields have become strings, which is
  // exactly what happens to card_states.fsrs_card through jsonb.
  it('survives being stored as JSON and read back', async () => {
    const fsrsCard = await newCardState(NOW)
    const stored = JSON.parse(JSON.stringify(fsrsCard)) as Record<string, unknown>
    const result = await reviewCard({
      fsrsCard: stored,
      grade: Grades.Good,
      now: NOW,
      examDate: null,
      timeZone: TZ,
    })
    expect(result.dueAt.getTime()).toBeGreaterThan(NOW.getTime())
  })

  it('returns a card that is JSON-serialisable without losing the due date', async () => {
    const first = await reviewCard({
      fsrsCard: await newCardState(NOW),
      grade: Grades.Good,
      now: NOW,
      examDate: null,
      timeZone: TZ,
    })
    const stored = JSON.parse(JSON.stringify(first.fsrsCard)) as Record<string, unknown>
    const hydrated = hydrateFsrsCard(stored)
    expect(hydrated.dueAt).toBeInstanceOf(Date)
    expect((hydrated.dueAt as Date).toISOString()).toBe(first.dueAt.toISOString())
  })
})
