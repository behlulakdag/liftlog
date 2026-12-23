import { describe, expect, it } from 'vitest'
import type { Exercise } from '../api/types'
import catalog from '../local/catalog/exercises.json'
import { editDistance, searchExercises } from './search'

const exercises = catalog as Exercise[]
const top = (query: string, count = 5) => searchExercises(exercises, query).slice(0, count).map((e) => e.name)

describe('editDistance', () => {
  it('counts a swapped pair as one mistake and stops at the limit', () => {
    expect(editDistance('bench', 'bench', 2)).toBe(0)
    expect(editDistance('benhc', 'bench', 2)).toBe(1)
    expect(editDistance('squat', 'bench', 1)).toBe(2)
  })
})

describe('exercise search', () => {
  it('puts the plain match first', () => {
    expect(top('squat')[0]).toBe('Squat')
    expect(top('bench')[0]).toBe('Bench Press')
    expect(top('deadlift')[0]).toBe('Deadlift')
  })

  it.each([
    ['benhc pres', 'Bench Press'],
    ['bemch', 'Bench Press'],
    ['squta', 'Squat'],
    ['deadlfit', 'Deadlift'],
    ['lateral rasie', 'Lateral Raise'],
    ['tricpes', 'Triceps Pushdown'],
    ['romanain', 'Romanian Deadlift'],
    ['pulup', 'Pull-up'],
    ['benchpress', 'Bench Press'],
  ])('finds what was meant by "%s"', (query, name) => {
    expect(top(query, 12)).toContain(name)
  })

  it.each([
    ['şınav', /push-up/i],
    ['sinav', /push-up/i],
    ['barfiks', /pull-up|chin-up/i],
    ['mekik', /crunch|sit-up/i],
    ['koşu', /running|treadmill/i],
    ['bacak pres', /leg press/i],
    ['dambıl omuz', /dumbbell/i],
  ])('knows the Turkish name "%s"', (query, name) => {
    expect(top(query)[0]).toMatch(name)
  })

  it('does not turn short words into other words, or nonsense into matches', () => {
    expect(top('row', 20).every((name) => /row/i.test(name))).toBe(true)
    expect(top('qwxzk')).toEqual([])
  })

  it('puts a favorite before an equal match', () => {
    const list = ['Cable Row', 'Seated Row'].map((name, id) => ({ id, name, muscleGroup: 'Back', custom: false, bodyweight: false, favorite: id === 1 }))
    expect(searchExercises(list, 'row').map((e) => e.name)).toEqual(['Seated Row', 'Cable Row'])
  })
})
