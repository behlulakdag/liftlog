import type { PlanEntryInput, PlanItem, RoutineExercise, RoutineInput, WorkoutSet } from '../api/types'
import { formatLoad } from './format'
import { groupByExercise } from './workoutLogic'

// Pure logic for routines and the workout screen, kept apart from the components so it can be unit-tested.

const MAX_WEIGHT_KG = 9999.99

export const ROUTINE_NAME_MAX = 60
export const ROUTINE_MAX_REPS = 100
/** Far beyond any real workout; only keeps a stuck finger from creating thousands of rows */
export const MAX_PLANNED_SETS = 99
const DEFAULT_SETS = 3
const DEFAULT_REPS = 10

/** An open row's values as the user sees them; strings so an empty weight can be told apart from 0. */
export interface RowValues {
  weight: string
  reps: string
}

export interface PlannedRow extends RowValues {
  key: string
  /** 0-based position of this set within the exercise; stays the same as earlier rows get logged */
  setIndex: number
}

/** One exercise of the workout: what was logged, then what is still open. */
export interface WorkoutCard {
  item: PlanItem
  logged: WorkoutSet[]
  rows: PlannedRow[]
}

export const rowKey = (exerciseId: number, setIndex: number) => `${exerciseId}:${setIndex}`

/**
 * Prefill: exactly the same set of the last workout. A set beyond those repeats what was just logged today, and
 * a first time starts empty. Nothing is ever added on top; progressing is the lifter's own call.
 *
 * Once a set was done with another weight than last time, the open ones follow it. The screen carries a changed
 * weight on while it is open, but phones close apps in the background, and then only the logged sets remember it.
 */
export function prefillRow(item: PlanItem, setIndex: number, logged: WorkoutSet[]): RowValues {
  const doneToday = logged.at(-1)
  const source = item.lastSets[setIndex] ?? doneToday ?? item.lastSets.at(-1)
  const sameSetLastTime = item.lastSets[logged.length - 1]
  const changed = doneToday && sameSetLastTime && doneToday.weightKg !== sameSetLastTime.weightKg
  if (source) return { weight: String(changed ? doneToday.weightKg : source.weightKg), reps: String(source.reps) }
  return { weight: item.bodyweight ? '0' : '', reps: item.targetReps === null ? '' : String(item.targetReps) }
}

/**
 * The workout as cards, in the plan's order; exercises logged without being planned follow at the end. Open rows
 * are never stored: they are the planned count minus the logged sets, so there can always be more sets than planned.
 */
export function buildCards(plan: PlanItem[], sets: WorkoutSet[], edits: Record<string, RowValues>): WorkoutCard[] {
  const groups = new Map(groupByExercise(sets).map((group) => [group.exerciseId, group]))
  const items = new Map<number, PlanItem>()
  for (const item of plan) {
    // Old routines could list an exercise twice; on the workout it is one card with all its sets
    const known = items.get(item.exerciseId)
    items.set(item.exerciseId, known ? { ...known, plannedSets: known.plannedSets + item.plannedSets } : item)
  }
  for (const group of groups.values()) {
    if (items.has(group.exerciseId)) continue
    const { exerciseId, exerciseName: name } = group
    items.set(exerciseId, { exerciseId, name, bodyweight: group.sets[0].bodyweight, plannedSets: group.sets.length, targetReps: null, lastSets: [], lastDate: null })
  }
  return [...items.values()].map((item) => {
    const logged = groups.get(item.exerciseId)?.sets ?? []
    const rows: PlannedRow[] = []
    for (let setIndex = logged.length; setIndex < item.plannedSets; setIndex++) {
      const key = rowKey(item.exerciseId, setIndex)
      // An extra set repeats the open row above it, with whatever was typed there
      const above = setIndex >= item.lastSets.length ? rows.at(-1) : undefined
      const values = edits[key] ?? above ?? prefillRow(item, setIndex, logged)
      rows.push({ key, setIndex, weight: values.weight, reps: values.reps })
    }
    return { item, logged, rows }
  })
}

/** The cards as they are stored: their order and how many sets each is meant to have. */
export const toPlanEntries = (items: PlanItem[]): PlanEntryInput[] =>
  items.map((item) => ({ exerciseId: item.exerciseId, sets: Math.min(MAX_PLANNED_SETS, item.plannedSets), targetReps: item.targetReps }))

/** One more (or one fewer) open row; never below what is already logged. */
export function withRowCount(cards: WorkoutCard[], exerciseId: number, delta: 1 | -1): PlanItem[] {
  return cards.map(({ item, logged }) =>
    item.exerciseId === exerciseId ? { ...item, plannedSets: Math.max(logged.length, Math.max(item.plannedSets, logged.length) + delta) } : item,
  )
}

/** The routine this workout turned into: the sets done (or still planned), and the reps done most often. */
export function routineFromCards(cards: WorkoutCard[]): RoutineInput['exercises'] {
  return cards.map(({ item, logged }) => ({
    exerciseId: item.exerciseId,
    sets: Math.max(1, logged.length || item.plannedSets),
    targetReps: clampTargetReps(usualReps(logged) ?? item.targetReps ?? item.lastSets[0]?.reps ?? DEFAULT_REPS),
  }))
}

function usualReps(sets: WorkoutSet[]): number | undefined {
  const counts = new Map<number, number>()
  for (const set of sets) counts.set(set.reps, (counts.get(set.reps) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0]
}

/** A past workout as the plan of a new one. */
export const planFromSets = (sets: WorkoutSet[]): PlanEntryInput[] =>
  groupByExercise(sets).map((group) => ({ exerciseId: group.exerciseId, sets: group.sets.length, targetReps: usualReps(group.sets) ?? null }))

/**
 * Changing a row also changes the rows after it: lifters mostly keep the new weight for the remaining
 * sets, so bumping set 2 to 82.5 kg should not leave set 3 at 80.
 */
export function cascadeEdit(
  edits: Record<string, RowValues>,
  rows: PlannedRow[],
  fromSetIndex: number,
  patch: Partial<RowValues>,
): Record<string, RowValues> {
  const next = { ...edits }
  for (const row of rows) {
    if (row.setIndex < fromSetIndex) continue
    next[row.key] = { weight: row.weight, reps: row.reps, ...patch }
  }
  return next
}

/** ± on the weight: never below 0, rounded to 2 decimals so 0.1 + 0.2 style float noise never shows. */
export function stepWeight(weight: string, deltaKg: number): string {
  const current = Number(weight)
  const base = Number.isFinite(current) ? current : 0
  return String(Math.min(MAX_WEIGHT_KG, Math.max(0, Math.round((base + deltaKg) * 100) / 100)))
}

/** "Bench Press 3×8 · Row 3×10" */
export function routineSummary(exercises: Pick<RoutineExercise, 'name' | 'sets' | 'targetReps'>[]): string {
  return exercises.map((e) => `${e.name} ${e.sets}×${e.targetReps}`).join(' · ')
}

export const clampSets = (n: number) => Math.min(MAX_PLANNED_SETS, Math.max(1, Math.round(n)))
export const clampTargetReps = (n: number) => Math.min(ROUTINE_MAX_REPS, Math.max(1, Math.round(n)))

/** The list with one element taken out and put back at another place. */
export function moveTo<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

/** A newly picked exercise takes over the scheme of the one before it, since routines tend to repeat it. */
export const newRoutineExercise = (exercise: Pick<RoutineExercise, 'name' | 'bodyweight'> & { id: number }, previous: RoutineExercise | undefined): RoutineExercise => ({
  exerciseId: exercise.id,
  name: exercise.name,
  bodyweight: exercise.bodyweight,
  sets: previous?.sets ?? DEFAULT_SETS,
  targetReps: previous?.targetReps ?? DEFAULT_REPS,
})

/** Routines saved long ago may list an exercise twice; in the editor it is one row with all its sets. */
export function mergeDuplicates(exercises: RoutineExercise[]): RoutineExercise[] {
  const merged = new Map<number, RoutineExercise>()
  for (const exercise of exercises) {
    const known = merged.get(exercise.exerciseId)
    merged.set(exercise.exerciseId, known ? { ...known, sets: known.sets + exercise.sets } : exercise)
  }
  return [...merged.values()]
}

/** Sets a newly added exercise starts with: as many as last time, else as many as the exercise above it. */
export const plannedSetsFor = (item: Pick<PlanItem, 'lastSets'>, above: Pick<PlanItem, 'plannedSets'> | undefined) =>
  item.lastSets.length || above?.plannedSets || DEFAULT_SETS

export type RoutineField = 'name' | 'exercises'

/** A routine needs a name and at least one exercise. */
export function validateRoutine(name: string, exercises: RoutineExercise[]): { input: RoutineInput | null; errors: Set<RoutineField> } {
  const errors = new Set<RoutineField>()
  const trimmed = name.trim()
  if (trimmed.length === 0 || trimmed.length > ROUTINE_NAME_MAX) errors.add('name')
  if (exercises.length === 0) errors.add('exercises')
  if (errors.size > 0) return { input: null, errors }
  return {
    input: {
      name: trimmed,
      exercises: exercises.map((e) => ({ exerciseId: e.exerciseId, sets: clampSets(e.sets), targetReps: clampTargetReps(e.targetReps) })),
    },
    errors,
  }
}

/** "80 kg × 8 · 8 · 6", with the weight repeated only where it changes: "80 kg × 8 · 85 kg × 6" */
export function lastSetsText(item: Pick<PlanItem, 'lastSets' | 'bodyweight'>): string {
  return item.lastSets
    .map((set, i) => (i > 0 && item.lastSets[i - 1].weightKg === set.weightKg ? String(set.reps) : `${formatLoad(set.weightKg, item.bodyweight)} × ${set.reps}`))
    .join(' · ')
}

/** ± on the reps: at least 1, since a set of 0 reps is not a set. */
export function stepReps(reps: string, delta: number): string {
  const current = Number(reps)
  return String(Math.min(ROUTINE_MAX_REPS * 10, Math.max(1, (Number.isFinite(current) ? Math.round(current) : 0) + delta)))
}
