import { AppError, type DownloadedFile, type LocalHandler, type RequestOptions } from '../api/client'
import type { Exercise, FoodEntry, FoodInput, FrequentFood, NutritionDay, NutritionGoals, Page, PersonalRecord, PlanItem, Profile, Program, Routine, RoutineInput, SetInput, WaterDay, WorkoutDetail, WorkoutRecap, WorkoutSet, WorkoutSummary } from '../api/types'
import builtInExercises from './catalog/exercises.json'
import { daysBetween, plusDays } from './dates'
import type { LocalDb } from './db'
import { newId, type PlanEntry, type Row, type SetRow, type SettingRow, type Tables, type WorkoutRow } from './schema'
import * as stats from './stats'
import { round2, type SetFact } from './stats'

/**
 * Answers the app's own data requests on the phone, under the same paths and with the same JSON the API uses.
 * The screens cannot tell the difference, and only what is not listed here (League, groups, accounts) goes out
 * to the network.
 */

const MAX_GOALS = 6
const MAX_LOGGED_WEIGHT_KG = 400
const FREQUENT_WINDOW_DAYS = 60
const MAX_FREQUENT = 12
/** Workouts from before plans were kept per workout show their routine's open sets only while they are recent */
const OLD_PLAN_DAYS = 2

interface Request {
  params: string[]
  query: URLSearchParams
  body: unknown
  blob?: Blob
}

type Route = (request: Request) => Promise<unknown>

export interface LocalServerOptions {
  db: LocalDb
  /** Sends a request to the real server */
  remote: <T>(path: string, options?: RequestOptions) => Promise<T>
  today: () => string
  now?: () => number
}

const live = <T extends Row>(rows: T[]): T[] => rows.filter((row) => !row.deleted)
const upsert = <T extends Row>(rows: T[], row: T): T[] => [...rows.filter((r) => r.id !== row.id), row]
/** Only the id and the time stay behind, enough for a merge to know the row is gone */
const remove = <T extends Row>(rows: T[], matches: (row: T) => boolean, at: number): T[] =>
  rows.map((row) => (!row.deleted && matches(row) ? ({ id: row.id, updatedAt: at, deleted: true } as T) : row))

function find<T extends Row>(rows: T[], id: number | string): T {
  const row = rows.find((r) => r.id === id && !r.deleted)
  if (!row) throw new AppError('notFound')
  return row
}

type Setting<Id extends SettingRow['id']> = Extract<SettingRow, { id: Id }>
const setting = <Id extends SettingRow['id']>(tables: Tables, id: Id) => live(tables.settings).find((s): s is Setting<Id> => s.id === id)

const cleanText = (text: string | null | undefined) => text?.trim() || null

export function exercisesOf(tables: Tables): Exercise[] {
  const custom = live(tables.exercises).map(
    (row): Exercise => ({
      id: row.id,
      name: row.name,
      muscleGroup: row.muscleGroup,
      bodyweight: row.bodyweight,
      custom: true,
      equipment: null,
      muscles: stats.musclesOfGroup(row.muscleGroup),
    }),
  )
  return [...(builtInExercises as Omit<Exercise, 'custom'>[]).map((e) => ({ ...e, custom: false })), ...custom].sort(stats.byName)
}

const bodyWeightOf = (tables: Tables) => setting(tables, 'profile')?.bodyWeightKg ?? 0

/** Every set with its workout and exercise, in order of training */
export function factsOf(tables: Tables): SetFact[] {
  const exercises = new Map(exercisesOf(tables).map((e) => [e.id, e]))
  const workouts = new Map(live(tables.workouts).map((w) => [w.id, w]))
  const bodyWeight = bodyWeightOf(tables)
  return live(tables.sets)
    .flatMap((set) => {
      const workout = workouts.get(set.workoutId)
      const exercise = exercises.get(set.exerciseId)
      return workout && exercise ? [{ set, workout, exercise, loadKg: set.weightKg + (exercise.bodyweight ? bodyWeight : 0) }] : []
    })
    .sort(stats.compareFacts)
}

function setResponse({ set, exercise }: Pick<SetFact, 'set' | 'exercise'>, newPersonalRecord = false): WorkoutSet {
  return {
    id: set.id,
    exerciseId: exercise.id,
    exerciseName: exercise.name,
    setOrder: set.setOrder,
    reps: set.reps,
    weightKg: set.weightKg,
    rpe: set.rpe,
    newPersonalRecord,
    bodyweight: exercise.bodyweight,
    cardio: stats.isCardio(exercise),
    durationSec: set.durationSec ?? null,
    distanceM: set.distanceM ?? null,
    calories: set.calories ?? null,
  }
}

function workoutDetail(tables: Tables, workout: WorkoutRow): WorkoutDetail {
  const facts = factsOf(tables).filter((f) => f.workout.id === workout.id)
  return {
    id: workout.id,
    workoutDate: workout.workoutDate,
    notes: workout.notes,
    totalVolumeKg: stats.volumeOf(facts),
    sets: facts.map((f) => setResponse(f)),
    routineId: workout.routineId,
  }
}

function routineResponse(tables: Tables, id: number): Routine {
  const row = find(tables.routines, id)
  const exercises = new Map(exercisesOf(tables).map((e) => [e.id, e]))
  return {
    id: row.id,
    name: row.name,
    exercises: row.exercises.flatMap((entry) => {
      const exercise = exercises.get(entry.exerciseId)
      return exercise ? [{ ...entry, name: exercise.name, bodyweight: exercise.bodyweight }] : []
    }),
  }
}

function planEntries(tables: Tables, workout: WorkoutRow, today: string): PlanEntry[] {
  if (workout.plan) return workout.plan
  const routine = live(tables.routines).find((r) => r.id === workout.routineId)
  return routine && daysBetween(workout.workoutDate, today) <= OLD_PLAN_DAYS ? routine.exercises : []
}

/** What this workout is meant to contain, each exercise with the sets of the last time it was done */
function planItems(tables: Tables, workout: WorkoutRow, today: string): PlanItem[] {
  const exercises = new Map(exercisesOf(tables).map((e) => [e.id, e]))
  const facts = factsOf(tables)
  return planEntries(tables, workout, today).flatMap((entry) => {
    const exercise = exercises.get(entry.exerciseId)
    if (!exercise) return []
    const last = lastSession(facts, entry.exerciseId, workout)
    return [
      {
        exerciseId: exercise.id,
        name: exercise.name,
        bodyweight: exercise.bodyweight,
        plannedSets: entry.sets,
        targetReps: entry.targetReps,
        lastSets: last.map((f) => ({ weightKg: f.set.weightKg, reps: f.set.reps })),
        lastDate: last[0]?.workout.workoutDate ?? null,
      },
    ]
  })
}

function lastSession(facts: SetFact[], exerciseId: number, before: WorkoutRow): SetFact[] {
  const earlier = facts.filter((f) => f.exercise.id === exerciseId && stats.compareWorkouts(f.workout, before) < 0)
  return earlier.filter((f) => f.workout.id === earlier.at(-1)!.workout.id)
}

function profileResponse(tables: Tables): Profile {
  const profile = setting(tables, 'profile')
  return {
    id: 0,
    displayName: profile?.displayName ?? null,
    heightCm: profile?.heightCm ?? null,
    bodyWeightKg: profile?.bodyWeightKg ?? null,
    avatarVersion: setting(tables, 'avatar')?.updatedAt ?? null,
    shareTraining: setting(tables, 'sharing')?.shareTraining ?? false,
  }
}

function nutritionDay(tables: Tables, date: string): NutritionDay {
  const entries = live(tables.foodEntries).filter((e) => e.entryDate === date).sort((a, b) => a.id - b.id)
  const total = (pick: (e: FoodInput) => number | null) => round2(entries.reduce((sum, e) => sum + (pick(e) ?? 0), 0))
  const goals = setting(tables, 'nutrition')
  return {
    date,
    entries: entries.map(foodResponse),
    totalCaloriesKcal: total((e) => e.caloriesKcal),
    totalProteinG: total((e) => e.proteinG),
    totalCarbsG: total((e) => e.carbsG),
    totalFatG: total((e) => e.fatG),
    goals: { calorieGoalKcal: goals?.calorieGoalKcal ?? null, proteinGoalG: goals?.proteinGoalG ?? null },
  }
}

const foodResponse = ({ updatedAt: _, deleted: __, ...entry }: Tables['foodEntries'][number]): FoodEntry => entry

function waterDay(tables: Tables, date: string): WaterDay {
  const settings = setting(tables, 'water')
  return {
    date,
    waterMl: live(tables.water).find((w) => w.id === date)?.waterMl ?? 0,
    goalMl: settings?.goalMl ?? null,
    glassMl: settings?.glassMl ?? 250,
  }
}

/** The heaviest set; for a bodyweight exercise the load added on top of the body */
const goalProgress = (record: PersonalRecord | undefined) => (!record ? 0 : record.bodyweight ? record.heaviestAddedKg : record.heaviestWeightKg)

const latestWeight = (tables: Tables) =>
  live(tables.weights).sort((a, b) => (a.id < b.id ? 1 : -1))[0]?.weightKg ?? setting(tables, 'profile')?.bodyWeightKg ?? null

function programResponse(tables: Tables, today: string): Program {
  const block = setting(tables, 'block')
  const weightGoal = setting(tables, 'weightGoal')
  const records = stats.personalRecords(factsOf(tables))
  const exercises = new Map(exercisesOf(tables).map((e) => [e.id, e]))
  return {
    blockStart: block?.startDate ?? null,
    blockWeeks: block?.weeks ?? null,
    currentWeek: block ? Math.max(1, Math.floor(daysBetween(block.startDate, today) / 7) + 1) : null,
    goals: live(tables.goals).flatMap((goal) => {
      const exercise = exercises.get(goal.id)
      if (!exercise) return []
      const currentKg = goalProgress(records.find((r) => r.exerciseId === goal.id))
      return [{ exerciseId: goal.id, exerciseName: exercise.name, bodyweight: exercise.bodyweight, startKg: goal.startKg, targetKg: goal.targetKg, currentKg }]
    }),
    weightGoal: weightGoal ? { startKg: weightGoal.startKg, targetKg: weightGoal.targetKg, currentKg: latestWeight(tables) } : null,
  }
}

function recapResponse(tables: Tables, workout: WorkoutRow, today: string): WorkoutRecap {
  const facts = factsOf(tables)
  const own = facts.filter((f) => f.workout.id === workout.id)
  const previous = stats.previousSession(workout, facts)
  return {
    workoutId: workout.id,
    workoutDate: workout.workoutDate,
    totalVolumeKg: stats.volumeOf(own),
    sets: own.length,
    exercises: new Set(own.map((f) => f.exercise.id)).size,
    personalRecords: stats.recordsOfWorkout(facts, workout.id),
    previousVolumeKg: previous?.volumeKg ?? null,
    previousWorkoutId: previous?.workout.id ?? null,
    previousWorkoutDate: previous?.workout.workoutDate ?? null,
    weekStreak: stats.weekStreak(live(tables.workouts).map((w) => w.workoutDate), today).weeks,
    muscles: stats.setsPerMuscle(own).map(({ muscle, sets }) => ({ muscle, sets })),
  }
}

function frequentFoods(tables: Tables, today: string): FrequentFood[] {
  const since = plusDays(today, -FREQUENT_WINDOW_DAYS)
  const foods = new Map<string, FrequentFood & { lastId: number }>()
  for (const e of live(tables.foodEntries)) {
    if (e.entryDate < since) continue
    const { name, caloriesKcal, proteinG, carbsG, fatG } = e
    const key = JSON.stringify([name, caloriesKcal, proteinG, carbsG, fatG])
    const known = foods.get(key)
    foods.set(key, { name, caloriesKcal, proteinG, carbsG, fatG, timesEaten: (known?.timesEaten ?? 0) + 1, lastId: Math.max(known?.lastId ?? 0, e.id) })
  }
  return [...foods.values()]
    .sort((a, b) => b.timesEaten - a.timesEaten || b.lastId - a.lastId)
    .slice(0, MAX_FREQUENT)
    .map(({ lastId: _, ...food }) => food)
}

/** Cardio is stored as one rep of nothing beside its time, so volume and records ignore it */
function setValues(exercise: Exercise, input: SetInput) {
  const cardio = stats.isCardio(exercise)
  if (cardio && input.durationSec == null) throw new AppError('validation', 'durationSec is required for cardio')
  return {
    exerciseId: exercise.id,
    reps: cardio ? 1 : input.reps,
    weightKg: cardio ? 0 : round2(input.weightKg),
    rpe: cardio ? null : (input.rpe ?? null),
    durationSec: cardio ? input.durationSec : null,
    distanceM: cardio ? (input.distanceM ?? null) : null,
    calories: cardio ? (input.calories ?? null) : null,
  }
}

function exerciseById(tables: Tables, id: number): Exercise {
  const exercise = exercisesOf(tables).find((e) => e.id === id)
  if (!exercise) throw new AppError('notFound')
  return exercise
}

/** Sets per exercise and the reps used most (the higher on a tie), in the order the exercises were done */
export function routineFromSets(facts: SetFact[]): RoutineInput['exercises'] {
  const byExercise = new Map<number, SetRow[]>()
  for (const { set, exercise } of facts) byExercise.set(exercise.id, [...(byExercise.get(exercise.id) ?? []), set])
  return [...byExercise.entries()].map(([exerciseId, sets]) => {
    const counts = new Map<number, number>()
    for (const set of sets) counts.set(set.reps, (counts.get(set.reps) ?? 0) + 1)
    const [targetReps] = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]
    return { exerciseId, sets: sets.length, targetReps: Math.min(100, targetReps) }
  })
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await new Response(blob).arrayBuffer())
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

export function createLocalServer({ db, remote, today, now = Date.now }: LocalServerOptions): LocalHandler {
  const read = async <T>(answer: (tables: Tables) => T): Promise<T> => answer((await db.read()).tables)
  const write = <T>(change: (tables: Tables, at: number) => T): Promise<T> => db.write((tables) => change(tables, now()))
  const todayOf = (query: URLSearchParams) => query.get('today') ?? today()

  const saveSetting = (tables: Tables, row: SettingRow) => {
    tables.settings = upsert(tables.settings, row)
  }
  /** The newest weigh-in is the weight that bodyweight exercises and BMI use */
  const syncProfileWeight = (tables: Tables, at: number) => {
    const newest = live(tables.weights).sort((a, b) => (a.id < b.id ? 1 : -1))[0]
    if (newest) saveSetting(tables, { id: 'profile', displayName: null, heightCm: null, ...setting(tables, 'profile'), bodyWeightKg: newest.weightKg, updatedAt: at })
  }
  const file = (text: string | Uint8Array, name: string, type: string): DownloadedFile => ({
    blob: new Blob([text as BlobPart], { type }),
    filename: `liftlog-${name}-${today()}.${type === 'application/zip' ? 'zip' : 'csv'}`,
  })

  const routes: [method: string, path: RegExp, route: Route][] = []
  const on = (method: string, path: string, route: Route) => {
    // ":" stands for one path segment
    routes.push([method, new RegExp(`^/api/v1${path.replace(/:/g, '([^/]+)')}$`), route])
  }

  // ---- Exercises ----
  on('GET', '/exercises', () =>
    read((tables) => {
      const favorites = new Set(live(tables.favorites).map((f) => f.id))
      const used = new Map<number, { times: Set<number>; last: string }>()
      for (const { exercise, workout } of factsOf(tables)) {
        const entry = used.get(exercise.id) ?? { times: new Set(), last: '' }
        entry.times.add(workout.id)
        entry.last = workout.workoutDate
        used.set(exercise.id, entry)
      }
      return exercisesOf(tables).map((e) => ({ ...e, favorite: favorites.has(e.id), timesUsed: used.get(e.id)?.times.size ?? 0, lastUsed: used.get(e.id)?.last ?? null }))
    }),
  )
  on('POST', '/exercises', ({ body }) =>
    write((tables, at) => {
      const input = body as { name: string; muscleGroup: string | null; bodyweight: boolean }
      const name = input.name.trim()
      if (exercisesOf(tables).some((e) => e.name.toLowerCase() === name.toLowerCase())) throw new AppError('conflict', `Exercise '${name}' already exists`)
      const row = { id: newId(at), updatedAt: at, name, muscleGroup: cleanText(input.muscleGroup), bodyweight: input.bodyweight }
      tables.exercises = [...tables.exercises, row]
      return exerciseById(tables, row.id)
    }),
  )
  on('PUT', '/exercises/:/favorite', ({ params, body }) =>
    write((tables, at) => {
      const { id } = exerciseById(tables, Number(params[0]))
      const { favorite } = body as { favorite: boolean }
      tables.favorites = upsert(tables.favorites, favorite ? { id, updatedAt: at } : { id, updatedAt: at, deleted: true })
    }),
  )

  // ---- Workouts and sets ----
  on('GET', '/workouts', ({ query }) =>
    read((tables): Page<WorkoutSummary> => {
      const page = Math.max(0, Number(query.get('page') ?? 0))
      const size = Math.min(100, Math.max(1, Number(query.get('size') ?? 20)))
      const factsByWorkout = new Map<number, SetFact[]>()
      for (const fact of factsOf(tables)) factsByWorkout.set(fact.workout.id, [...(factsByWorkout.get(fact.workout.id) ?? []), fact])
      const all = live(tables.workouts).sort((a, b) => -stats.compareWorkouts(a, b))
      const content = all.slice(page * size, (page + 1) * size).map((w): WorkoutSummary => {
        const facts = factsByWorkout.get(w.id) ?? []
        return {
          id: w.id,
          workoutDate: w.workoutDate,
          notes: w.notes,
          setCount: facts.length,
          exerciseCount: new Set(facts.map((f) => f.exercise.id)).size,
          totalVolumeKg: stats.volumeOf(facts),
          routineId: w.routineId,
        }
      })
      const totalPages = Math.ceil(all.length / size)
      return { content, page, size, totalElements: all.length, totalPages, last: page + 1 >= totalPages }
    }),
  )
  on('GET', '/workouts/:', ({ params }) => read((tables) => workoutDetail(tables, find(tables.workouts, Number(params[0])))))
  on('POST', '/workouts', ({ body }) =>
    write((tables, at) => {
      const input = body as { workoutDate: string; notes: string | null; plan?: PlanEntry[] }
      const row: WorkoutRow = { id: newId(at), updatedAt: at, workoutDate: input.workoutDate, notes: cleanText(input.notes), routineId: null, plan: input.plan ?? [] }
      tables.workouts = [...tables.workouts, row]
      return workoutDetail(tables, row)
    }),
  )
  on('PUT', '/workouts/:', ({ params, body }) =>
    write((tables, at) => {
      const input = body as { workoutDate: string; notes: string | null }
      const row = { ...find(tables.workouts, Number(params[0])), workoutDate: input.workoutDate, notes: cleanText(input.notes), updatedAt: at }
      tables.workouts = upsert(tables.workouts, row)
      return workoutDetail(tables, row)
    }),
  )
  on('DELETE', '/workouts/:', ({ params }) =>
    write((tables, at) => {
      const { id } = find(tables.workouts, Number(params[0]))
      tables.workouts = remove(tables.workouts, (w) => w.id === id, at)
      tables.sets = remove(tables.sets, (s) => s.workoutId === id, at)
    }),
  )
  on('GET', '/workouts/:/plan', ({ params }) => read((tables) => planItems(tables, find(tables.workouts, Number(params[0])), today())))
  on('PUT', '/workouts/:/plan', ({ params, body }) =>
    write((tables, at) => {
      const workout = find(tables.workouts, Number(params[0]))
      const plan = (body as PlanEntry[]).map(({ exerciseId, sets, targetReps }) => ({ exerciseId, sets, targetReps }))
      const row = { ...workout, plan, updatedAt: at }
      tables.workouts = upsert(tables.workouts, row)
      return planItems(tables, row, today())
    }),
  )
  on('GET', '/workouts/:/summary', ({ params }) => read((tables) => recapResponse(tables, find(tables.workouts, Number(params[0])), today())))
  on('POST', '/workouts/:/sets', ({ params, body }) =>
    write((tables, at) => {
      const workout = find(tables.workouts, Number(params[0]))
      const exercise = exerciseById(tables, (body as SetInput).exerciseId)
      const facts = factsOf(tables)
      const previousBest = stats.bestEstimate(facts.filter((f) => f.exercise.id === exercise.id))
      const setOrder = Math.max(0, ...facts.filter((f) => f.workout.id === workout.id).map((f) => f.set.setOrder)) + 1
      const set: SetRow = { id: newId(at), updatedAt: at, workoutId: workout.id, setOrder, ...setValues(exercise, body as SetInput) }
      tables.sets = [...tables.sets, set]
      // The very first set of an exercise is not announced as a record, and cardio never is
      const load = set.weightKg + (exercise.bodyweight ? bodyWeightOf(tables) : 0)
      const record = !stats.isCardio(exercise) && previousBest !== null && stats.estimateOneRepMax(load, set.reps) > previousBest
      return setResponse({ set, exercise }, record)
    }),
  )
  on('PUT', '/sets/:', ({ params, body }) =>
    write((tables, at) => {
      const exercise = exerciseById(tables, (body as SetInput).exerciseId)
      const set = { ...find(tables.sets, Number(params[0])), ...setValues(exercise, body as SetInput), updatedAt: at }
      tables.sets = upsert(tables.sets, set)
      return setResponse({ set, exercise })
    }),
  )
  on('DELETE', '/sets/:', ({ params }) =>
    write((tables, at) => {
      const { id } = find(tables.sets, Number(params[0]))
      tables.sets = remove(tables.sets, (s) => s.id === id, at)
    }),
  )

  // ---- Routines ----
  const routineRow = (tables: Tables, input: RoutineInput, id: number, at: number) => {
    const seen = new Set<number>()
    for (const { exerciseId } of input.exercises) {
      exerciseById(tables, exerciseId)
      if (seen.has(exerciseId)) throw new AppError('validation', 'exercise is already in the routine')
      seen.add(exerciseId)
    }
    return { id, updatedAt: at, name: input.name.trim(), exercises: input.exercises }
  }
  on('GET', '/routines', () => read((tables) => live(tables.routines).sort((a, b) => stats.byName(a, b) || a.id - b.id).map((r) => routineResponse(tables, r.id))))
  on('POST', '/routines', ({ body }) =>
    write((tables, at) => {
      const row = routineRow(tables, body as RoutineInput, newId(at), at)
      tables.routines = [...tables.routines, row]
      return routineResponse(tables, row.id)
    }),
  )
  on('PUT', '/routines/:', ({ params, body }) =>
    write((tables, at) => {
      const { id } = find(tables.routines, Number(params[0]))
      tables.routines = upsert(tables.routines, routineRow(tables, body as RoutineInput, id, at))
      return routineResponse(tables, id)
    }),
  )
  on('DELETE', '/routines/:', ({ params }) =>
    write((tables, at) => {
      const { id } = find(tables.routines, Number(params[0]))
      tables.routines = remove(tables.routines, (r) => r.id === id, at)
      // The workouts stay, they just no longer belong to a routine
      tables.workouts = tables.workouts.map((w) => (w.routineId === id ? { ...w, routineId: null, updatedAt: at } : w))
    }),
  )
  on('POST', '/routines/from-workout/:', ({ params, body }) =>
    write((tables, at) => {
      const workout = find(tables.workouts, Number(params[0]))
      const facts = factsOf(tables).filter((f) => f.workout.id === workout.id)
      if (facts.length === 0) throw new AppError('validation', 'workout has no sets to save')
      const name = (cleanText((body as { name?: string } | undefined)?.name) ?? workout.notes ?? workout.workoutDate).slice(0, 60).trim()
      const row = { id: newId(at), updatedAt: at, name, exercises: routineFromSets(facts) }
      tables.routines = [...tables.routines, row]
      return routineResponse(tables, row.id)
    }),
  )
  on('POST', '/routines/:/start', ({ params, body }) =>
    write((tables, at) => {
      const routine = find(tables.routines, Number(params[0]))
      const workoutDate = (body as { workoutDate?: string } | undefined)?.workoutDate ?? today()
      // The plan is a copy: changing today's workout leaves the routine alone, and the other way round
      const row: WorkoutRow = { id: newId(at), updatedAt: at, workoutDate, notes: routine.name, routineId: routine.id, plan: routine.exercises }
      tables.workouts = [...tables.workouts, row]
      return workoutDetail(tables, row)
    }),
  )

  // ---- Statistics ----
  on('GET', '/stats/prs', () => read((tables) => stats.personalRecords(factsOf(tables))))
  on('GET', '/stats/progress', ({ query }) => read((tables) => stats.progress(factsOf(tables).filter((f) => f.exercise.id === Number(query.get('exerciseId'))))))
  on('GET', '/stats/streak', () => read((tables) => stats.weekStreak(live(tables.workouts).map((w) => w.workoutDate), today())))
  on('GET', '/stats/cardio', () => read((tables) => stats.cardioHistory(factsOf(tables))))
  on('GET', '/stats/volume', ({ query }) => read((tables) => stats.weeklyVolume(factsOf(tables), Number(query.get('weeks') ?? 8), today())))
  on('GET', '/stats/muscles', ({ query }) =>
    read((tables) => {
      const days = Number(query.get('days') ?? 7)
      const to = todayOf(query)
      const from = plusDays(to, 1 - days)
      const inWindow = factsOf(tables).filter((f) => f.workout.workoutDate >= from && f.workout.workoutDate <= to)
      return { days, from, to, muscles: stats.setsPerMuscle(inWindow) }
    }),
  )

  // ---- Nutrition and water ----
  on('GET', '/foods', async () => (await import('./catalog/foods.json')).default)
  on('GET', '/nutrition/days/:', ({ params }) => read((tables) => nutritionDay(tables, params[0])))
  on('GET', '/nutrition/frequent', () => read((tables) => frequentFoods(tables, today())))
  on('POST', '/nutrition/entries', ({ body }) =>
    write((tables, at) => {
      const input = body as FoodInput
      const row = { ...input, name: input.name.trim(), grams: input.grams, id: newId(at), updatedAt: at }
      tables.foodEntries = [...tables.foodEntries, row]
      return foodResponse(row)
    }),
  )
  on('POST', '/nutrition/days/:/copy-from/:', ({ params: [target, source] }) =>
    write((tables, at) => {
      if (target === source) throw new AppError('validation', 'sourceDate must be a different day')
      const copies = live(tables.foodEntries)
        .filter((e) => e.entryDate === source)
        .sort((a, b) => a.id - b.id)
        .map((e) => ({ ...e, id: newId(at), entryDate: target, updatedAt: at }))
      tables.foodEntries = [...tables.foodEntries, ...copies]
      return copies.map(foodResponse)
    }),
  )
  on('DELETE', '/nutrition/entries/:', ({ params }) =>
    write((tables, at) => {
      const { id } = find(tables.foodEntries, Number(params[0]))
      tables.foodEntries = remove(tables.foodEntries, (e) => e.id === id, at)
    }),
  )
  on('PUT', '/nutrition/goals', ({ body }) =>
    write((tables, at) => {
      const { calorieGoalKcal, proteinGoalG } = body as NutritionGoals
      saveSetting(tables, { id: 'nutrition', calorieGoalKcal, proteinGoalG, updatedAt: at })
      return { calorieGoalKcal, proteinGoalG }
    }),
  )
  on('GET', '/water/days/:', ({ params }) => read((tables) => waterDay(tables, params[0])))
  on('POST', '/water/days/:/add', ({ params: [date], body }) =>
    write((tables, at) => {
      const waterMl = Math.min(20000, Math.max(0, waterDay(tables, date).waterMl + (body as { deltaMl: number }).deltaMl))
      tables.water = upsert(tables.water, { id: date, waterMl, updatedAt: at })
      return waterDay(tables, date)
    }),
  )
  on('PUT', '/water/days/:/settings', ({ params: [date], body }) =>
    write((tables, at) => {
      const { goalMl, glassMl } = body as { goalMl: number | null; glassMl: number }
      saveSetting(tables, { id: 'water', goalMl, glassMl, updatedAt: at })
      return waterDay(tables, date)
    }),
  )

  // ---- Training block and goals ----
  const removeSetting = (id: SettingRow['id']) => write((tables, at) => void (tables.settings = remove(tables.settings, (s) => s.id === id, at)))
  on('GET', '/program', ({ query }) => read((tables) => programResponse(tables, todayOf(query))))
  on('PUT', '/program/block', ({ query, body }) =>
    write((tables, at) => {
      saveSetting(tables, { id: 'block', ...(body as { startDate: string; weeks: number }), updatedAt: at })
      return programResponse(tables, todayOf(query))
    }),
  )
  on('DELETE', '/program/block', () => removeSetting('block'))
  on('PUT', '/program/goals/:', ({ params, query, body }) =>
    write((tables, at) => {
      const { id } = exerciseById(tables, Number(params[0]))
      const { targetKg } = body as { targetKg: number }
      const existing = live(tables.goals).find((g) => g.id === id)
      if (!existing && live(tables.goals).length >= MAX_GOALS) throw new AppError('validation', `at most ${MAX_GOALS} goals`)
      const startKg = existing?.startKg ?? goalProgress(stats.personalRecords(factsOf(tables)).find((r) => r.exerciseId === id))
      tables.goals = existing
        ? tables.goals.map((g) => (g.id === id ? { id, startKg, targetKg, updatedAt: at } : g))
        : upsert(tables.goals, { id, startKg, targetKg, updatedAt: at })
      return programResponse(tables, todayOf(query))
    }),
  )
  on('DELETE', '/program/goals/:', ({ params }) =>
    write((tables, at) => {
      const { id } = find(tables.goals, Number(params[0]))
      tables.goals = remove(tables.goals, (g) => g.id === id, at)
    }),
  )
  on('PUT', '/program/weight-goal', ({ query, body }) =>
    write((tables, at) => {
      const startKg = setting(tables, 'weightGoal')?.startKg ?? latestWeight(tables)
      saveSetting(tables, { id: 'weightGoal', startKg, targetKg: (body as { targetKg: number }).targetKg, updatedAt: at })
      return programResponse(tables, todayOf(query))
    }),
  )
  on('DELETE', '/program/weight-goal', () => removeSetting('weightGoal'))

  // ---- Profile and weight ----
  on('GET', '/profile', () => read(profileResponse))
  on('PUT', '/profile', ({ body }) =>
    write((tables, at) => {
      const input = body as { displayName: string | null; heightCm: number | null; bodyWeightKg: number | null }
      const weight = input.bodyWeightKg
      // Only a changed weight is logged, so saving a new name does not overwrite today's weigh-in
      if (weight !== null && weight !== (setting(tables, 'profile')?.bodyWeightKg ?? null) && weight <= MAX_LOGGED_WEIGHT_KG) {
        tables.weights = upsert(tables.weights, { id: today(), weightKg: weight, updatedAt: at })
      }
      saveSetting(tables, { id: 'profile', displayName: cleanText(input.displayName), heightCm: input.heightCm, bodyWeightKg: weight, updatedAt: at })
      return profileResponse(tables)
    }),
  )
  on('PUT', '/profile/share-training', async ({ body }) => {
    // The server decides what friends may see, so it has to agree before the phone shows the switch as changed
    await remote('/api/v1/profile/share-training', { method: 'PUT', body })
    return write((tables, at) => {
      saveSetting(tables, { id: 'sharing', shareTraining: (body as { enabled: boolean }).enabled, updatedAt: at })
      return profileResponse(tables)
    })
  })
  on('PUT', '/profile/avatar', async ({ blob }) => {
    if (!blob) throw new AppError('validation')
    const base64 = await toBase64(blob)
    return write((tables, at) => {
      saveSetting(tables, { id: 'avatar', contentType: blob.type, base64, updatedAt: at })
      return profileResponse(tables)
    })
  })
  on('GET', '/profile/avatar', () =>
    read((tables) => {
      const avatar = setting(tables, 'avatar')
      if (!avatar) throw new AppError('notFound')
      return new Blob([Uint8Array.from(atob(avatar.base64), (c) => c.charCodeAt(0))], { type: avatar.contentType })
    }),
  )
  on('DELETE', '/profile/avatar', () => removeSetting('avatar'))
  on('GET', '/weight', ({ query }) =>
    read((tables) => stats.weightHistory(live(tables.weights).map((w) => ({ date: w.id, weightKg: w.weightKg })), Number(query.get('days') ?? 30), todayOf(query))),
  )
  on('PUT', '/weight/:', ({ params: [date], body }) =>
    write((tables, at) => {
      if (date > today()) throw new AppError('validation', 'date must not be in the future')
      const { weightKg } = body as { weightKg: number }
      tables.weights = upsert(tables.weights, { id: date, weightKg, updatedAt: at })
      syncProfileWeight(tables, at)
      return { date, weightKg }
    }),
  )
  on('DELETE', '/weight/:', ({ params: [date] }) =>
    write((tables, at) => {
      find(tables.weights, date)
      tables.weights = remove(tables.weights, (w) => w.id === date, at)
      syncProfileWeight(tables, at)
    }),
  )

  // ---- Files ----
  const exporters = () => import('./exportFiles')
  on('GET', '/export/workouts.csv', async () => {
    const { workoutsCsv } = await exporters()
    return read((tables) => file(workoutsCsv(factsOf(tables)), 'antrenman', 'text/csv;charset=utf-8'))
  })
  on('GET', '/export/nutrition.csv', async () => {
    const { nutritionCsv } = await exporters()
    return read((tables) => file(nutritionCsv(tables), 'beslenme', 'text/csv;charset=utf-8'))
  })
  on('GET', '/export/all.zip', async () => {
    const { everythingZip } = await exporters()
    return read((tables) => file(everythingZip(tables, factsOf(tables)), 'veriler', 'application/zip'))
  })

  return (path, { method = 'GET', body, blob } = {}) => {
    const url = new URL(path, 'http://phone')
    for (const [routeMethod, pattern, route] of routes) {
      const match = routeMethod === method ? pattern.exec(url.pathname) : null
      if (match) return route({ params: match.slice(1).map(decodeURIComponent), query: url.searchParams, body, blob })
    }
    return null
  }
}
