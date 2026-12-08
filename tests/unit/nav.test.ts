import { describe, expect, it } from 'vitest'
import { NAV_ITEMS, isCurrent, showsNav } from '@/lib/nav/items'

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
    expect(NAV_ITEMS.map((item) => item.href)).toEqual([
      '/',
      '/readiness',
      '/study/drill',
      '/import',
      '/settings',
    ])
  })
})

describe('showsNav', () => {
  it('shows the bar on every signed-in screen, a session included', () => {
    for (const path of ['/', '/study', '/study/drill', '/readiness', '/import', '/settings']) {
      expect(showsNav(path)).toBe(true)
    }
  })

  it('shows it on a subject page', () => {
    expect(showsNav('/readiness/comp0066')).toBe(true)
  })

  it('hides it where every link would bounce back to sign-in', () => {
    expect(showsNav('/sign-in')).toBe(false)
    expect(showsNav('/auth/callback')).toBe(false)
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

  it('marks Drill during a drill, and not from /study alone', () => {
    expect(isCurrent('/study/drill', '/study/drill')).toBe(true)
    expect(isCurrent('/study/drill', '/study')).toBe(false)
  })

  it('does not match a sibling whose path merely starts the same way', () => {
    expect(isCurrent('/import', '/importers')).toBe(false)
  })
})
