import { expect, it } from 'vitest'
import { giantTitle } from './giantTitle'

it('gives a short name the largest size on one line', () => {
  expect(giantTitle('İtiş').lines).toEqual(['İtiş'])
  expect(giantTitle('İtiş').size).toBeGreaterThan(giantTitle('Bacak').size)
})

it('breaks a long name into even lines and shrinks it', () => {
  const title = giantTitle('Upper Body Strength')
  expect(title.lines).toEqual(['Upper Body', 'Strength'])
  expect(title.size).toBeLessThan(giantTitle('Upper').size)
})

it('keeps one endless word on one line', () => {
  expect(giantTitle('Donaudampfschifffahrt').lines).toHaveLength(1)
  expect(giantTitle('Donaudampfschifffahrt').size).toBeLessThan(11)
})
