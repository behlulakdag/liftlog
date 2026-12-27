import { describe, expect, it } from 'vitest'
import { gearOf, nextWeight, type Gear } from './plates'

const bar: Gear = { barKg: 20, stepKg: 2.5 }

describe('nextWeight', () => {
  it('steps by the equipment and never goes below zero', () => {
    expect(nextWeight('80', 1, bar)).toBe('82.5')
    expect(nextWeight('26', -1, { barKg: 0, stepKg: 2 })).toBe('24')
    expect(nextWeight('1', -1, bar)).toBe('0')
  })

  it('starts an empty weight at the empty bar', () => {
    expect(nextWeight('', 1, bar)).toBe('20')
    expect(nextWeight('', 1, { barKg: 0, stepKg: 5 })).toBe('5')
    expect(nextWeight('', -1, bar)).toBe('')
  })
})

describe('gearOf', () => {
  it('follows the catalog, and knows machines loaded with plates', () => {
    expect(gearOf({ name: 'Bench Press', equipment: 'BARBELL', bodyweight: false })).toEqual(bar)
    expect(gearOf({ name: 'Lat Pulldown', equipment: 'CABLE', bodyweight: false }).stepKg).toBe(5)
    expect(gearOf({ name: 'Leg Press', equipment: 'MACHINE', bodyweight: false })).toEqual({ barKg: 0, stepKg: 2.5 })
    expect(gearOf({ name: 'Pull-up', equipment: 'BODYWEIGHT', bodyweight: true }).barKg).toBe(0)
    expect(gearOf({ name: 'My move', equipment: null, bodyweight: false }).stepKg).toBe(2.5)
  })
})
