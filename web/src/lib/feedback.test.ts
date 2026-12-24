import { afterEach, describe, expect, it, vi } from 'vitest'
import { beep, unlockAudio } from './feedback'

afterEach(() => vi.unstubAllGlobals())

describe('unlockAudio', () => {
  it('stays quiet on a phone without sound, so the set behind the tap is still saved', () => {
    vi.stubGlobal('AudioContext', undefined)
    expect(() => unlockAudio()).not.toThrow()
    expect(() => beep()).not.toThrow()
  })
})
