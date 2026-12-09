/**
 * POST /api/grades — the buffered flush (FR-031, T035).
 *
 * A route handler rather than a Server Action, for two reasons the contract
 * names. `navigator.sendBeacon` and a `keepalive` fetch are the only requests
 * that survive the page being closed, and neither can invoke a Server Action.
 * And Next dispatches Server Actions one at a time per client, so a backlog
 * would go out in series when it should go in one request.
 *
 * Nothing here redirects. A redirect to the sign-in page is the right answer
 * for a page and a useless one for a beacon, which has no one to show it to.
 */

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getLearner } from '@/lib/auth/session'
import { createClient } from '@/lib/supabase/server'
import { createReviewStore, learnerTimeZone } from '@/lib/review/store'
import { submitGradeWith } from '@/lib/review/submit'
import { writePosition } from '@/lib/review/session-store'
import { positionSchema } from '@/lib/study/position'

/**
 * A session is tens of cards. The cap is high enough that no honest backlog
 * reaches it and low enough that one request cannot ask the scheduler to run
 * ten thousand times.
 */
const MAX_EVENTS = 500

const gradeEvent = z.object({
  clientReviewId: z.uuid(),
  cardId: z.uuid(),
  grade: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  /**
   * One mode since spec 023 (FR-138). A beacon from a page that was open
   * before the drill was retired carries 'drill' and is rejected here rather
   * than quietly recorded as a scheduled review — there is no longer any way
   * to store a drill, and converting one would reschedule a card the learner
   * was told nothing would move. Rejected is the honest answer, and the
   * session's indicator says so.
   */
  mode: z.literal('scheduled'),
  reviewedAt: z.iso.datetime({ offset: true }),
})

const payload = z.object({
  events: z.array(gradeEvent).min(1).max(MAX_EVENTS),
  /**
   * Validated separately, below. Where the session travels, it travels with
   * the grade — but it must never be able to reject one: a grade cannot be
   * asked for again and an arrangement can (FR-140, and FR-031 before it).
   */
  session: z.unknown().optional(),
})

/** Where the session had got to when this flush was sent (spec 026). */
const sessionPosition = z.object({
  subjectId: z.uuid(),
  position: positionSchema,
})

type Result = {
  applied: string[]
  alreadyApplied: string[]
  failed: { clientReviewId: string; reason: string }[]
}

export async function POST(request: Request): Promise<Response> {
  const learner = await getLearner()
  if (!learner) {
    return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
  }

  // sendBeacon sends text/plain unless the body is a typed Blob, so the
  // content type is not worth insisting on; the schema is the real check.
  let body: unknown
  try {
    body = JSON.parse(await request.text())
  } catch {
    return NextResponse.json({ error: 'Body is not JSON' }, { status: 400 })
  }

  const parsed = payload.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Malformed grade events', detail: z.treeifyError(parsed.error) },
      { status: 400 },
    )
  }

  const { supabase, pendingHeaders } = await createClient()
  const timeZone = await learnerTimeZone(supabase)
  const store = createReviewStore(supabase, timeZone)

  // In the order the learner graded them, not the order they arrived.
  const events = [...parsed.data.events].sort(
    (left, right) => new Date(left.reviewedAt).getTime() - new Date(right.reviewedAt).getTime(),
  )

  const result: Result = { applied: [], alreadyApplied: [], failed: [] }

  for (const event of events) {
    // Sequential on purpose. Two grades of the same card in one flush — the
    // Again case — must be applied in order, and the second depends on the
    // state the first wrote.
    try {
      const outcome = await submitGradeWith({ store, event })

      if (!outcome.ok) {
        result.failed.push({ clientReviewId: event.clientReviewId, reason: outcome.reason })
      } else if (outcome.alreadyApplied) {
        result.alreadyApplied.push(event.clientReviewId)
      } else {
        result.applied.push(event.clientReviewId)
      }
    } catch (error) {
      // One event failing must not roll back the others, so each is caught
      // here rather than letting the loop abort. A duplicate that lost the
      // race reports as stored, because it is.
      const message = error instanceof Error ? error.message : 'Unknown error'
      if (message.includes('duplicate key value') || message.includes('23505')) {
        result.alreadyApplied.push(event.clientReviewId)
      } else {
        result.failed.push({ clientReviewId: event.clientReviewId, reason: message })
      }
    }
  }

  // After the grades, and never in their way. A rejected or unparseable
  // position leaves the stored arrangement where it was, which resumes the
  // session a few cards earlier — those cards are then offered again, and the
  // grades already stored make them idempotent on arrival.
  const session = sessionPosition.safeParse(parsed.data.session)
  if (session.success && result.applied.length + result.alreadyApplied.length > 0) {
    try {
      await writePosition({
        supabase,
        timeZone,
        subjectId: session.data.subjectId,
        position: session.data.position,
      })
    } catch {
      // Storing the arrangement is best-effort by design. The grades are in.
    }
  }

  const response = NextResponse.json(result)
  // A response carrying refreshed auth cookies must not be cached by a CDN.
  for (const [name, value] of Object.entries(pendingHeaders)) {
    response.headers.set(name, value)
  }
  return response
}
