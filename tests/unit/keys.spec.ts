import { describe, expect, it } from 'vitest'
import { SHORTCUTS, matchKey } from '../../src/keys'

describe('matchKey', () => {
  it('runs a single key at once', () => {
    expect(matchKey('', 'j')).toEqual({ action: 'down', buffer: '' })
    expect(matchKey('', 'G')).toEqual({ action: 'bottom', buffer: '' })
    expect(matchKey('', 'Enter')).toEqual({ action: 'edit', buffer: '' })
  })

  it('waits after the first key of a sequence', () => {
    expect(matchKey('', 'g')).toEqual({ buffer: 'g' })
    expect(matchKey('', 'd')).toEqual({ buffer: 'd' })
  })

  it('runs the sequence on its second key', () => {
    expect(matchKey('g', 'g').action).toBe('top')
    expect(matchKey('g', 't').action).toBe('today')
    expect(matchKey('g', 'u').action).toBe('upcoming')
    expect(matchKey('g', 'p').action).toBe('projects')
    expect(matchKey('d', 'd').action).toBe('delete')
  })

  it('treats a key that does not finish the sequence as a fresh key', () => {
    expect(matchKey('g', 'j')).toEqual({ action: 'down', buffer: '' })
    expect(matchKey('d', 'g')).toEqual({ buffer: 'g' })
  })

  it('ignores unknown keys and tells G from g', () => {
    expect(matchKey('', 'z')).toEqual({ buffer: '' })
    expect(matchKey('g', 'z')).toEqual({ buffer: '' })
    expect(matchKey('', 'g').action).toBeUndefined()
  })
})

describe('SHORTCUTS', () => {
  const keys = SHORTCUTS.flatMap((s) => s.keys)

  it('has no key twice', () => {
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('has no key that is the start of another, which would make it unreachable', () => {
    for (const a of keys) for (const b of keys) if (a !== b) expect(b.startsWith(a)).toBe(false)
  })
})
