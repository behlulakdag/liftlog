import type { FoodInput, SetInput } from '../api/types'

// The phone's own database. Every row carries the time of its last change and deletions leave a marked row
// behind, so two copies (this phone and a backup, or two devices) can be merged row by row without losing either.

export interface Row {
  id: number | string
  updatedAt: number
  deleted?: true
}

export interface CustomExerciseRow extends Row {
  id: number
  name: string
  muscleGroup: string | null
  bodyweight: boolean
}

export interface RoutineRow extends Row {
  id: number
  name: string
  exercises: { exerciseId: number; sets: number; targetReps: number }[]
}

/** What the user means to do in one workout; copied from the routine at the start, then free to change. */
export interface PlanEntry {
  exerciseId: number
  sets: number
  targetReps: number | null
}

export interface WorkoutRow extends Row {
  id: number
  workoutDate: string
  notes: string | null
  routineId: number | null
  /** Missing on workouts from before plans were kept per workout; those fall back to their routine */
  plan?: PlanEntry[]
}

export interface SetRow extends Row, SetInput {
  id: number
  workoutId: number
  setOrder: number
}

export interface FoodEntryRow extends Row, FoodInput {
  id: number
}

/** id = the date */
export interface WaterRow extends Row {
  id: string
  waterMl: number
}

/** id = the date */
export interface WeightRow extends Row {
  id: string
  weightKg: number
}

/** id = the exercise */
export interface GoalRow extends Row {
  id: number
  startKg: number
  targetKg: number
}

/** id = the exercise */
export interface FavoriteRow extends Row {
  id: number
}

/** One row per topic, so changing the water goal on one device never overwrites the name set on another. */
export type SettingRow = Row &
  (
    | { id: 'profile'; displayName: string | null; heightCm: number | null; bodyWeightKg: number | null }
    | { id: 'sharing'; shareTraining: boolean }
    | { id: 'nutrition'; calorieGoalKcal: number | null; proteinGoalG: number | null }
    | { id: 'water'; goalMl: number | null; glassMl: number }
    | { id: 'block'; startDate: string; weeks: number }
    | { id: 'weightGoal'; startKg: number | null; targetKg: number }
    | { id: 'avatar'; contentType: string; base64: string }
  )

export interface Tables {
  exercises: CustomExerciseRow[]
  routines: RoutineRow[]
  workouts: WorkoutRow[]
  sets: SetRow[]
  foodEntries: FoodEntryRow[]
  water: WaterRow[]
  weights: WeightRow[]
  goals: GoalRow[]
  favorites: FavoriteRow[]
  settings: SettingRow[]
}

export type TableName = keyof Tables

export const TABLE_NAMES: TableName[] = [
  'exercises', 'routines', 'workouts', 'sets', 'foodEntries', 'water', 'weights', 'goals', 'favorites', 'settings',
]

export const emptyTables = (): Tables => ({
  exercises: [], routines: [], workouts: [], sets: [], foodEntries: [], water: [], weights: [], goals: [], favorites: [], settings: [],
})

/** Bookkeeping about the backup; stays on this phone and is never part of a backup itself. */
export interface Meta {
  /** Goes up with every change */
  changeSeq: number
  /** changeSeq of the last state the server has */
  backedUpSeq: number
  /** The server's number for the last backup seen here; null until the first contact */
  revision: number | null
  lastBackupAt: number | null
}

export const INITIAL_META: Meta = { changeSeq: 0, backedUpSeq: 0, revision: null, lastBackupAt: null }

/**
 * Ids for new rows: milliseconds and three random digits. Far above any id the server ever gave out, unique
 * across devices in practice, still a safe integer, and later rows sort after earlier ones.
 */
let lastId = 0
export function newId(now = Date.now()): number {
  lastId = Math.max(lastId + 1, now * 1000 + Math.floor(Math.random() * 1000))
  return lastId
}
