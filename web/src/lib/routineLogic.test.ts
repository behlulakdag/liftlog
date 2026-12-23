import { describe, expect, it } from 'vitest'
import type { PlanItem, RoutineExercise, WorkoutSet } from '../api/types'
import {
  buildCards,
  cascadeEdit,
  clampSets,
  clampTargetReps,
  mergeDuplicates,
  moveTo,
  newRoutineExercise,
  plannedSetsFor,
  planFromSets,
  routineFromCards,
  routineSummary,
  stepWeight,
  toPlanEntries,
  validateRoutine,
  withRowCount,
} from './routineLogic'

const bench: PlanItem = {
  exerciseId: 1,
  name: 'Bench Press',
  bodyweight: false,
  plannedSets: 3,
  targetReps: 8,
  lastSets: [
    { weightKg: 80, reps: 8 },
    { weightKg: 80, reps: 7 },
    { weightKg: 75, reps: 9 },
  ],
  lastDate: '2026-12-16',
}
const row: PlanItem = { ...bench, exerciseId: 2, name: 'Barbell Row', lastSets: [], lastDate: null }

let nextId = 1
const set = (exerciseId: number, weightKg: number, reps: number): WorkoutSet => ({
  id: nextId++, exerciseId, exerciseName: `Exercise ${exerciseId}`, setOrder: nextId, reps, weightKg, rpe: null, newPersonalRecord: false, bodyweight: false,
})
const values = (rows: { weight: string; reps: string }[]) => rows.map((r) => `${r.weight}x${r.reps}`)

describe('open rows', () => {
  it('repeat the last workout set by set and never add anything', () => {
    expect(values(buildCards([bench], [], {})[0].rows)).toEqual(['80x8', '80x7', '75x9'])
  })

  it('start empty the first time, with the planned reps if there are any', () => {
    expect(values(buildCards([row], [], {})[0].rows)).toEqual(['x8', 'x8', 'x8'])
    expect(values(buildCards([{ ...row, targetReps: null, bodyweight: true, plannedSets: 1 }], [], {})[0].rows)).toEqual(['0x'])
  })

  it('go away as sets are logged and keep their place', () => {
    const [card] = buildCards([bench], [set(1, 80, 8)], {})
    expect(card.rows.map((r) => r.setIndex)).toEqual([1, 2])
    expect(values(card.rows)).toEqual(['80x7', '75x9'])
  })

  it('follow a weight changed today, also after the app was closed in between', () => {
    expect(values(buildCards([bench], [set(1, 85, 8)], {})[0].rows)).toEqual(['85x7', '85x9'])
    expect(values(buildCards([bench], [set(1, 85, 8), set(1, 80, 7)], {})[0].rows)).toEqual(['75x9'])
  })

  it('let an extra set repeat the one just done today, not an older one', () => {
    const [card] = buildCards([{ ...bench, plannedSets: 4 }], [set(1, 85, 6), set(1, 85, 6), set(1, 85, 5)], {})
    expect(values(card.rows)).toEqual(['85x5'])
  })

  it('let an extra set repeat what was typed in the row above it', () => {
    const edits = { '1:2': { weight: '90', reps: '4' } }
    expect(values(buildCards([{ ...bench, plannedSets: 4 }], [], edits)[0].rows)).toEqual(['80x8', '80x7', '90x4', '90x4'])
  })

  it('show more logged sets than planned without a limit', () => {
    const sets = Array.from({ length: 12 }, () => set(1, 80, 8))
    const [card] = buildCards([bench], sets, {})
    expect(card.logged).toHaveLength(12)
    expect(card.rows).toEqual([])
    expect(withRowCount([card], 1, 1)[0].plannedSets).toBe(13)
  })

  it('list exercises that were never planned after the planned ones', () => {
    expect(buildCards([bench], [set(9, 20, 10), set(1, 80, 8)], {}).map((c) => c.item.exerciseId)).toEqual([1, 9])
  })

  it('make one card of an exercise an old routine lists twice', () => {
    const cards = buildCards([bench, { ...bench, plannedSets: 2 }], [], {})
    expect(cards).toHaveLength(1)
    expect(cards[0].rows).toHaveLength(5)
  })
})

describe('withRowCount', () => {
  it('takes away open rows only, never logged sets', () => {
    const cards = buildCards([bench], [set(1, 80, 8), set(1, 80, 8)], {})
    const [once] = withRowCount(cards, 1, -1)
    expect(once.plannedSets).toBe(2)
    expect(withRowCount([{ ...cards[0], item: once, rows: [] }], 1, -1)[0].plannedSets).toBe(2)
  })
})

describe('cascadeEdit', () => {
  it('changes the edited row and the ones after it, not the ones before', () => {
    const [card] = buildCards([bench], [], {})
    const edits = cascadeEdit({}, card.rows, 1, { weight: '85' })
    expect(values(buildCards([bench], [], edits)[0].rows)).toEqual(['80x8', '85x7', '85x9'])
  })
})

describe('steps', () => {
  it('step the weight by 2.5 kg, never below 0 and without floating point noise', () => {
    expect(stepWeight('80', 2.5)).toBe('82.5')
    expect(stepWeight('1', -2.5)).toBe('0')
    expect(stepWeight('0.1', 0.2)).toBe('0.3')
  })
})

describe('a workout and its routine', () => {
  it('makes a routine of the sets done and the usual reps, in the shown order', () => {
    const cards = buildCards([row, bench], [set(1, 80, 8), set(1, 80, 6), set(1, 80, 6), set(1, 80, 6)], {})
    expect(routineFromCards(cards)).toEqual([
      { exerciseId: 2, sets: 3, targetReps: 8 },
      { exerciseId: 1, sets: 4, targetReps: 6 },
    ])
  })

  it('repeats a past workout as a plan', () => {
    expect(planFromSets([set(1, 80, 8), set(2, 60, 10), set(1, 80, 8)])).toEqual([
      { exerciseId: 1, sets: 2, targetReps: 8 },
      { exerciseId: 2, sets: 1, targetReps: 10 },
    ])
  })

  it('stores only order, set count and reps', () => {
    expect(toPlanEntries([bench])).toEqual([{ exerciseId: 1, sets: 3, targetReps: 8 }])
  })

  it('opens an added exercise with as many sets as last time, else like the one above', () => {
    expect(plannedSetsFor({ lastSets: [{ weightKg: 1, reps: 1 }] }, { plannedSets: 5 })).toBe(1)
    expect(plannedSetsFor({ lastSets: [] }, { plannedSets: 5 })).toBe(5)
    expect(plannedSetsFor({ lastSets: [] }, undefined)).toBe(3)
  })
})

describe('routine editor', () => {
  const exercises: RoutineExercise[] = [1, 2, 3].map((exerciseId) => ({ exerciseId, name: `E${exerciseId}`, bodyweight: false, sets: 3, targetReps: 8 }))

  it('summarizes exercises as sets × reps', () => {
    expect(routineSummary(exercises.slice(0, 2))).toBe('E1 3×8 · E2 3×8')
  })

  it('moves an exercise to any place and ignores impossible moves', () => {
    expect(moveTo(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c'])
    expect(moveTo(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(moveTo(['a', 'b'], 0, 2)).toEqual(['a', 'b'])
  })

  it('gives a new exercise the scheme of the one before it', () => {
    const picked = { id: 7, name: 'Dip', bodyweight: true }
    expect(newRoutineExercise(picked, { ...exercises[0], sets: 5, targetReps: 5 })).toMatchObject({ exerciseId: 7, sets: 5, targetReps: 5 })
    expect(newRoutineExercise(picked, undefined)).toMatchObject({ sets: 3, targetReps: 10 })
  })

  it('merges an exercise an old routine lists twice', () => {
    expect(mergeDuplicates([exercises[0], exercises[1], exercises[0]]).map((e) => [e.exerciseId, e.sets])).toEqual([[1, 6], [2, 3]])
  })

  it('allows more than 10 sets and more than 20 exercises', () => {
    expect(clampSets(15)).toBe(15)
    expect(clampSets(0)).toBe(1)
    expect(clampTargetReps(101)).toBe(100)
    const many = Array.from({ length: 30 }, (_, i) => ({ ...exercises[0], exerciseId: i + 1 }))
    expect(validateRoutine('Big', many).input?.exercises).toHaveLength(30)
  })

  it('requires a name and an exercise, and trims the name', () => {
    expect([...validateRoutine('  ', []).errors].sort()).toEqual(['exercises', 'name'])
    expect(validateRoutine('x'.repeat(61), exercises).errors.has('name')).toBe(true)
    expect(validateRoutine(' Push ', exercises).input?.name).toBe('Push')
  })
})
