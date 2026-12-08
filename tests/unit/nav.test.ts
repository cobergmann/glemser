import { describe, expect, it } from 'vitest'
import { NAV_ITEMS, isCurrent, navItemsFor, showsNav } from '@/lib/nav/items'

describe('NAV_ITEMS', () => {
  it('starts at Home, which is the way out of a session', () => {
    expect(NAV_ITEMS[0]).toEqual({ href: '/', label: 'Home' })
  })

  it('offers no link straight into a session', () => {
    // The due count on the entry screen is what says whether a session is
    // worth starting, and a nav link to /study would skip it.
    expect(NAV_ITEMS.map((item) => item.href)).not.toContain('/study')
  })

  it('reaches every top-level page, so no screen is a dead end', () => {
    expect(NAV_ITEMS.map((item) => item.href)).toEqual(['/', '/readiness', '/import', '/settings'])
  })
})

describe('navItemsFor', () => {
  it('gives a curator the whole bar', () => {
    expect(navItemsFor({ curator: true })).toEqual(NAV_ITEMS)
  })

  it('leaves Import out for everyone else', () => {
    // Importing writes the shared deck, so it is a curator's screen (FR-090).
    // A link to it in the one bar every screen carries would be a locked door.
    const items = navItemsFor({ curator: false }).map((item) => item.href)
    expect(items).not.toContain('/import')
    expect(items).toEqual(['/', '/readiness', '/settings'])
  })

  it('leaves every other destination reachable', () => {
    // Nothing else is curation, so nothing else may quietly disappear with it.
    const items = navItemsFor({ curator: false })
    expect(items).toHaveLength(NAV_ITEMS.length - 1)
    expect(items[0]).toEqual({ href: '/', label: 'Home' })
  })
})

describe('showsNav', () => {
  it('shows the bar on every signed-in screen, a session included', () => {
    for (const path of ['/', '/study', '/readiness', '/import', '/settings']) {
      expect(showsNav(path)).toBe(true)
    }
  })

  it('shows it on a subject page', () => {
    expect(showsNav('/readiness/comp0066')).toBe(true)
  })

  it('hides it where every link would bounce back to sign-in', () => {
    expect(showsNav('/sign-in')).toBe(false)
    expect(showsNav('/auth/sign-out')).toBe(false)
  })

  it('hides it offline, where no navigation can be served', () => {
    expect(showsNav('/offline')).toBe(false)
  })

  it('does not hide it on a path that merely starts the same way', () => {
    expect(showsNav('/sign-in-help')).toBe(true)
  })
})

describe('isCurrent', () => {
  it('marks the page being looked at', () => {
    expect(isCurrent('/settings', '/settings')).toBe(true)
    expect(isCurrent('/import', '/settings')).toBe(false)
  })

  it('marks a section from one of its subpages', () => {
    expect(isCurrent('/readiness', '/readiness/comp0066')).toBe(true)
  })

  it('marks Home only on Home, or it would be current everywhere', () => {
    expect(isCurrent('/', '/')).toBe(true)
    expect(isCurrent('/', '/settings')).toBe(false)
  })

  it('marks nothing during a scheduled session', () => {
    // A session is not a destination in the bar, so no item claims it.
    expect(NAV_ITEMS.filter((item) => isCurrent(item.href, '/study'))).toEqual([])
  })

  it('marks nothing during a subject session either', () => {
    // `/study/<id>` is a session, not a destination: the bar is how a learner
    // leaves it, so no item should light up as though they had arrived.
    const id = '7a2d3e4f-0000-4000-8000-000000000001'
    expect(NAV_ITEMS.filter((item) => isCurrent(item.href, `/study/${id}`))).toEqual([])
  })

  it('does not match a sibling whose path merely starts the same way', () => {
    expect(isCurrent('/import', '/importers')).toBe(false)
  })
})
