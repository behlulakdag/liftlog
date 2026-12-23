import { beforeEach, describe, expect, it } from 'vitest'
import { defaultGear, gearOf, nextWeight, pinPosition, platesPerSide, saveGear } from './plates'

const bar = { kind: 'bar', barKg: 20, stepKg: 2.5 } as const

describe('platesPerSide', () => {
  it('fills one side with the heaviest plates first', () => {
    expect(platesPerSide(80, 20)).toEqual({ plates: [20, 10], restKg: 0 })
    expect(platesPerSide(142.5, 20)).toEqual({ plates: [20, 20, 20, 1.25], restKg: 0 })
    expect(platesPerSide(300, 20).plates).toHaveLength(7)
  })

  it('is empty for the empty bar and below it', () => {
    expect(platesPerSide(20, 20)).toEqual({ plates: [], restKg: 0 })
    expect(platesPerSide(15, 20)).toEqual({ plates: [], restKg: 0 })
  })

  it('says what no plate can make up', () => {
    expect(platesPerSide(81, 20)).toEqual({ plates: [20, 10], restKg: 0.5 })
  })
})

describe('pinPosition', () => {
  it('counts slabs, with the add-on weight between two of them', () => {
    expect(pinPosition(30, 5)).toEqual({ slab: 6, extraKg: 0 })
    expect(pinPosition(52.5, 5)).toEqual({ slab: 10, extraKg: 2.5 })
    expect(pinPosition(35, 7)).toEqual({ slab: 5, extraKg: 0 })
  })
})

describe('nextWeight', () => {
  it('steps by the equipment and never goes below zero', () => {
    expect(nextWeight('80', 1, bar)).toBe('82.5')
    expect(nextWeight('26', -1, { kind: 'dumbbell', barKg: 0, stepKg: 2 })).toBe('24')
    expect(nextWeight('1', -1, bar)).toBe('0')
  })

  it('starts an empty weight at the empty bar', () => {
    expect(nextWeight('', 1, bar)).toBe('20')
    expect(nextWeight('', 1, { kind: 'stack', barKg: 0, stepKg: 5 })).toBe('5')
    expect(nextWeight('', -1, bar)).toBe('')
  })
})

describe('gear', () => {
  beforeEach(() => localStorage.clear())
  const machine = { id: 4, name: 'Lat Pulldown', equipment: 'CABLE' as const, bodyweight: false }

  it('follows the catalog, and knows machines loaded with plates', () => {
    expect(defaultGear(machine).kind).toBe('stack')
    expect(defaultGear({ name: 'Leg Press', equipment: 'MACHINE', bodyweight: false })).toMatchObject({ kind: 'bar', barKg: 0 })
    expect(defaultGear({ name: 'Pull-up', equipment: 'BODYWEIGHT', bodyweight: true }).kind).toBe('body')
    expect(defaultGear({ name: 'My move', equipment: null, bodyweight: false }).kind).toBe('plain')
  })

  it("keeps the user's own choice for that exercise only", () => {
    saveGear(4, { kind: 'stack', barKg: 0, stepKg: 7 })
    expect(gearOf(machine).stepKg).toBe(7)
    expect(gearOf({ ...machine, id: 5 }).stepKg).toBe(5)
  })

  it('falls back to the default when the stored text is broken', () => {
    localStorage.setItem('liftlog.gear', '{oops')
    expect(gearOf(machine).stepKg).toBe(5)
  })
})
