import { describe, expect, it } from 'vitest'
import { safeRedirectTarget } from '@/lib/auth/redirect-target'

describe('safeRedirectTarget', () => {
  it('passes a same-site path through', () => {
    expect(safeRedirectTarget('/study/chapter-3')).toBe('/study/chapter-3')
  })

  it('falls back to the root when there is no target', () => {
    expect(safeRedirectTarget(null)).toBe('/')
    expect(safeRedirectTarget('')).toBe('/')
  })

  it('refuses an absolute URL to another origin', () => {
    expect(safeRedirectTarget('https://evil.example/phish')).toBe('/')
    expect(safeRedirectTarget('http://evil.example')).toBe('/')
  })

  it('refuses a protocol-relative URL, which browsers treat as absolute', () => {
    expect(safeRedirectTarget('//evil.example/phish')).toBe('/')
  })

  it('refuses a backslash-escaped protocol-relative URL', () => {
    // Some browsers normalise `/\` to `//`, which would leave the site.
    expect(safeRedirectTarget('/\\evil.example')).toBe('/')
  })

  it('refuses a scheme-relative target that is not a path', () => {
    expect(safeRedirectTarget('javascript:alert(1)')).toBe('/')
  })
})
