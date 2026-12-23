import type { SetInput } from '../api/types'
import builtInExercises from './catalog/exercises.json'
import { emptyTables, newId, type SettingRow, type Tables } from './schema'

/** What the server returns for `?legacy=true`: the rows from when it was the only place the data lived. */
export interface LegacyData {
  profile: {
    displayName: string | null
    heightCm: number | null
    bodyWeightKg: number | null
    shareTraining: boolean
    calorieGoalKcal: number | null
    proteinGoalG: number | null
    waterGoalMl: number | null
    glassMl: number
    blockStart: string | null
    blockWeeks: number | null
    weightGoalKg: number | null
    weightGoalStartKg: number | null
  }
  avatar: { contentType: string; base64: string } | null
  exercises: { id: number; name: string; muscleGroup: string | null; bodyweight: boolean; custom: boolean }[]
  routines: { id: number; name: string; exercises: { exerciseId: number; sets: number; targetReps: number }[] }[]
  workouts: { id: number; workoutDate: string; notes: string | null; routineId: number | null }[]
  sets: (SetInput & { id: number; workoutId: number; setOrder: number })[]
  foodEntries: { id: number; entryDate: string; name: string; caloriesKcal: number; proteinG: number; carbsG: number | null; fatG: number | null; grams?: number }[]
  water: { date: string; waterMl: number }[]
  weights: { date: string; weightKg: number }[]
  goals: { exerciseId: number; startKg: number; targetKg: number }[]
}

/** Older than anything done on a phone, so in a merge a later edit or deletion always wins over the old row */
const LEGACY_TIME = 1
/** Keeps the user's own exercises clear of the built-in ids */
const CUSTOM_ID_OFFSET = 1_000_000

/**
 * The old server's exercise ids → the ids on the phone. Built-in exercises are matched by name; the rest keep
 * their number with an offset, so every device that imports the same data ends up with the same ids.
 */
export function exerciseIdMap(legacy: Pick<LegacyData, 'exercises'>): Map<number, number> {
  const builtIn = new Map(builtInExercises.map((e) => [e.name, e.id]))
  return new Map(legacy.exercises.map((e) => [e.id, (!e.custom && builtIn.get(e.name)) || CUSTOM_ID_OFFSET + e.id]))
}

export function convertLegacy(legacy: LegacyData): Tables {
  const updatedAt = LEGACY_TIME
  const ids = exerciseIdMap(legacy)
  const exerciseId = (id: number) => ids.get(id)!
  const tables = emptyTables()

  const used = new Set([...legacy.sets.map((s) => s.exerciseId), ...legacy.goals.map((g) => g.exerciseId), ...legacy.routines.flatMap((r) => r.exercises.map((e) => e.exerciseId))])
  tables.exercises = legacy.exercises
    // A built-in the app does not know (never expected) is kept as the user's own if anything needs it
    .filter((e) => exerciseId(e.id) >= CUSTOM_ID_OFFSET && (e.custom || used.has(e.id)))
    .map((e) => ({ id: exerciseId(e.id), updatedAt, name: e.name, muscleGroup: e.muscleGroup, bodyweight: e.bodyweight }))
  tables.routines = legacy.routines.map((r) => ({ id: r.id, updatedAt, name: r.name, exercises: r.exercises.map((e) => ({ ...e, exerciseId: exerciseId(e.exerciseId) })) }))
  tables.workouts = legacy.workouts.map((w) => ({ ...w, updatedAt }))
  tables.sets = legacy.sets.map((s) => ({ ...s, exerciseId: exerciseId(s.exerciseId), updatedAt }))
  tables.foodEntries = legacy.foodEntries.map((e) => ({ ...e, grams: e.grams ?? undefined, updatedAt }))
  tables.water = legacy.water.map((w) => ({ id: w.date, waterMl: w.waterMl, updatedAt }))
  tables.weights = legacy.weights.map((w) => ({ id: w.date, weightKg: w.weightKg, updatedAt }))
  tables.goals = legacy.goals.map((g) => ({ id: exerciseId(g.exerciseId), startKg: g.startKg, targetKg: g.targetKg, updatedAt }))

  const p = legacy.profile
  const settings: (SettingRow | false)[] = [
    (p.displayName !== null || p.heightCm !== null || p.bodyWeightKg !== null) && { id: 'profile', updatedAt, displayName: p.displayName, heightCm: p.heightCm, bodyWeightKg: p.bodyWeightKg },
    p.shareTraining && { id: 'sharing', updatedAt, shareTraining: true },
    (p.calorieGoalKcal !== null || p.proteinGoalG !== null) && { id: 'nutrition', updatedAt, calorieGoalKcal: p.calorieGoalKcal, proteinGoalG: p.proteinGoalG },
    (p.waterGoalMl !== null || p.glassMl !== 250) && { id: 'water', updatedAt, goalMl: p.waterGoalMl, glassMl: p.glassMl },
    p.blockStart !== null && p.blockWeeks !== null && { id: 'block', updatedAt, startDate: p.blockStart, weeks: p.blockWeeks },
    p.weightGoalKg !== null && { id: 'weightGoal', updatedAt, startKg: p.weightGoalStartKg, targetKg: p.weightGoalKg },
    legacy.avatar !== null && { id: 'avatar', updatedAt, ...legacy.avatar },
  ]
  tables.settings = settings.filter((s) => s !== false)
  return tables
}

// ---- Sets that were still waiting to be sent ----

/** Where earlier versions of the app kept sets logged without a connection */
export const OUTBOX_KEY = 'liftlog.outbox.v1'

/** One change an earlier version had not sent yet; ids are the server's, or a negative one for a waiting set */
export interface WaitingChange {
  kind: 'create' | 'update' | 'delete'
  workoutId: number
  setId?: number
  body?: SetInput
  localSetId?: number
  /** It was sent, but the answer never came: the server may already have it */
  inFlight?: boolean
  expectedSetOrder?: number
}

/** Applies the waiting changes to the imported data, in the order they were made. */
export function applyWaitingChanges(tables: Tables, changes: WaitingChange[], exerciseIds: Map<number, number>, at: number) {
  const savedIds = new Map<number, number>()
  for (const change of changes) {
    const body = change.body && { ...change.body, exerciseId: exerciseIds.get(change.body.exerciseId) ?? change.body.exerciseId }
    if (change.kind === 'create') {
      if (!body || !tables.workouts.some((w) => w.id === change.workoutId && !w.deleted)) continue
      const inWorkout = tables.sets.filter((s) => s.workoutId === change.workoutId && !s.deleted)
      const alreadySaved =
        change.inFlight &&
        inWorkout.find((s) => s.setOrder === change.expectedSetOrder && s.exerciseId === body.exerciseId && s.reps === body.reps && s.weightKg === body.weightKg)
      const id = alreadySaved ? alreadySaved.id : newId(at)
      if (!alreadySaved) {
        const setOrder = Math.max(0, ...inWorkout.map((s) => s.setOrder)) + 1
        tables.sets = [...tables.sets, { ...body, id, workoutId: change.workoutId, setOrder, updatedAt: at }]
      }
      if (change.localSetId !== undefined) savedIds.set(change.localSetId, id)
    } else if (change.setId !== undefined) {
      const id = savedIds.get(change.setId) ?? change.setId
      tables.sets = tables.sets.map((s) => {
        if (s.id !== id || s.deleted) return s
        return change.kind === 'delete' ? { ...s, updatedAt: at, deleted: true as const } : { ...s, ...body, updatedAt: at }
      })
    }
  }
}
