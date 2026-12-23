import { describe, expect, it } from 'vitest'
import { t } from './i18n'
import { compareWithLast, headlineOf, setsLine, spokenName } from './progressText'

const sets = (weightKg: number, ...reps: number[]) => reps.map((r) => ({ weightKg, reps: r }))
const result = (name: string, last: ReturnType<typeof sets>, today: ReturnType<typeof sets>) => ({
  item: { name, bodyweight: false },
  comparison: compareWithLast(last, today),
})

describe('compareWithLast', () => {
  it('names the weight first, then the reps', () => {
    expect(compareWithLast(sets(26, 10, 9), sets(28, 8, 8))).toMatchObject({ change: t.kgMore('2'), better: true })
    expect(compareWithLast(sets(80, 8, 7), sets(80, 8, 9))).toMatchObject({ change: t.repsMore(2), better: true })
    expect(compareWithLast(sets(80, 8, 8), sets(80, 8))).toMatchObject({ change: t.repsLess(8), better: false })
    expect(compareWithLast(sets(80, 8), sets(80, 8)).change).toBe(t.sameAsLast)
  })

  it('has words for a first time and for nothing done', () => {
    expect(compareWithLast([], sets(80, 8)).change).toBe(t.firstTimeDone)
    expect(compareWithLast(sets(80, 8), []).change).toBe(t.notDone)
  })
})

describe('headlineOf', () => {
  it('says the new weight before extra reps', () => {
    const headline = headlineOf([
      result('Bench Press', sets(80, 8), sets(80, 12)),
      result('Incline Dumbbell Press', sets(26, 10), sets(28, 8)),
    ])
    expect(headline).toBe(t.headlineKg('Incline', '28'))
  })

  it('covers reps, a tie, a first workout and an empty one', () => {
    expect(headlineOf([result('Row', sets(60, 8), sets(60, 10))])).toBe(t.headlineReps('Row', 2))
    expect(headlineOf([result('Row', sets(60, 8), sets(60, 8))])).toBe(t.headlineSame)
    expect(headlineOf([result('Row', [], sets(60, 8))])).toBe(t.headlineFirst)
    expect(headlineOf([result('Row', sets(60, 8), sets(60, 6))])).toBe(t.headlineDone)
    expect(headlineOf([result('Row', sets(60, 8), [])])).toBe(t.headlineNothing)
  })
})

it('writes the weight once per run of sets', () => {
  expect(setsLine([...sets(80, 8, 8), ...sets(85, 6)], false)).toBe(`${t.kg('80')} × 8 8, ${t.kg('85')} × 6`)
})

it('shortens only names that stay clear', () => {
  expect(spokenName('Incline Dumbbell Press')).toBe('Incline')
  expect(spokenName('Leg Press')).toBe('Leg Press')
  expect(spokenName('Cable Crunch')).toBe('Crunch')
  expect(spokenName('Machine')).toBe('Machine')
})
