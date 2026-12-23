import type { CardioHistory, Exercise, ExerciseMuscle, MuscleStat, PersonalRecord, ProgressPoint, RecapRecord, Streak, WeeklyVolume, WeightHistory } from '../api/types'
import { daysBetween, mondayOf, plusDays } from './dates'
import type { SetRow, WorkoutRow } from './schema'

// Every number is computed from the sets when it is asked for and never stored, so editing or deleting a set
// can never leave a wrong record behind. The rules are the ones the API used, so nobody's history changes.

/** Two decimals, halves up; the small nudge undoes binary noise such as 1.005 being stored as 1.00499… */
export const round2 = (n: number) => Math.round(n * 100 + 1e-7) / 100
const round1 = (n: number) => Math.round(n * 10 + 1e-7) / 10

/** Epley: weight × (1 + reps / 30); a single rep is already a true maximum */
export const estimateOneRepMax = (weightKg: number, reps: number) => round2(reps === 1 ? weightKg : weightKg * (1 + reps / 30))

/** A set together with its workout and exercise */
export interface SetFact {
  set: SetRow
  workout: WorkoutRow
  exercise: Exercise
  /** What really moved: body weight counts on top for bodyweight exercises */
  loadKg: number
}

export const isCardio = (exercise: Pick<Exercise, 'equipment'>) => exercise.equipment === 'CARDIO'
export const volumeOf = (facts: SetFact[]) => round2(facts.reduce((sum, f) => sum + f.set.reps * f.loadKg, 0))

export const byName = (a: { name: string }, b: { name: string }) => compareText(a.name, b.name)
const compareText = (a: string, b: string) => {
  const [x, y] = [a.toLowerCase(), b.toLowerCase()]
  return x < y ? -1 : x > y ? 1 : 0
}

/** Order of training: date, then the workout started first, then the order of the sets */
export const compareWorkouts = (a: WorkoutRow, b: WorkoutRow) => (a.workoutDate === b.workoutDate ? a.id - b.id : a.workoutDate < b.workoutDate ? -1 : 1)
export const compareFacts = (a: SetFact, b: SetFact) => compareWorkouts(a.workout, b.workout) || a.set.setOrder - b.set.setOrder

function groupBy<K, T>(items: T[], key: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>()
  for (const item of items) {
    const group = groups.get(key(item))
    if (group) group.push(item)
    else groups.set(key(item), [item])
  }
  return groups
}

const estimateOf = (f: SetFact) => estimateOneRepMax(f.loadKg, f.set.reps)

/** The best estimated 1RM, or null without a set */
export const bestEstimate = (facts: SetFact[]) => (facts.length === 0 ? null : Math.max(...facts.map(estimateOf)))

/** @param facts in order of training, so a tie keeps the earlier set */
export function personalRecords(facts: SetFact[]): PersonalRecord[] {
  const lifting = facts.filter((f) => !isCardio(f.exercise))
  return [...groupBy(lifting, (f) => f.exercise.id).values()]
    .map((group) => {
      const heaviest = group.reduce((best, f) => (f.loadKg > best.loadKg || (f.loadKg === best.loadKg && f.set.reps > best.set.reps) ? f : best))
      const strongest = group.reduce((best, f) => (estimateOf(f) > estimateOf(best) ? f : best))
      return {
        exerciseId: heaviest.exercise.id,
        exerciseName: heaviest.exercise.name,
        heaviestWeightKg: round2(heaviest.loadKg),
        heaviestReps: heaviest.set.reps,
        heaviestDate: heaviest.workout.workoutDate,
        bestEstimated1RmKg: estimateOf(strongest),
        bestEstimated1RmDate: strongest.workout.workoutDate,
        totalSets: group.length,
        heaviestAddedKg: heaviest.set.weightKg,
        bodyweight: heaviest.exercise.bodyweight,
      }
    })
    .sort((a, b) => compareText(a.exerciseName, b.exerciseName))
}

export function progress(facts: SetFact[]): ProgressPoint[] {
  const lifting = facts.filter((f) => !isCardio(f.exercise))
  return [...groupBy(lifting, (f) => f.workout.workoutDate).entries()].map(([date, sets]) => ({
    date,
    topWeightKg: round2(Math.max(...sets.map((f) => f.loadKg))),
    estimated1RmKg: bestEstimate(sets)!,
    volumeKg: volumeOf(sets),
  }))
}

export function cardioHistory(facts: SetFact[]): CardioHistory[] {
  const cardio = facts.filter((f) => isCardio(f.exercise) && f.set.durationSec != null)
  return [...groupBy(cardio, (f) => f.exercise.id).values()]
    .map((group) => ({
      exerciseId: group[0].exercise.id,
      exerciseName: group[0].exercise.name,
      sessions: [...groupBy(group, (f) => f.workout.workoutDate).entries()].map(([date, sets]) => {
        const distances = sets.flatMap((f) => (f.set.distanceM != null ? [f.set.distanceM] : []))
        return {
          date,
          durationSec: sets.reduce((sum, f) => sum + f.set.durationSec!, 0),
          distanceM: distances.length > 0 ? distances.reduce((a, b) => a + b) : null,
        }
      }),
    }))
    .sort((a, b) => compareText(a.exerciseName, b.exerciseName))
}

/** One entry per week, oldest first; weeks without training are zeros so the chart has no gaps */
export function weeklyVolume(facts: SetFact[], weeks: number, today: string): WeeklyVolume[] {
  const byWeek = groupBy(facts, (f) => mondayOf(f.workout.workoutDate))
  const count = Math.min(52, Math.max(1, weeks))
  const thisMonday = mondayOf(today)
  return Array.from({ length: count }, (_, i) => {
    const weekStart = plusDays(thisMonday, -7 * (count - 1 - i))
    const sets = byWeek.get(weekStart) ?? []
    return { weekStart, volumeKg: volumeOf(sets), setCount: sets.length, cardioSeconds: sets.reduce((sum, f) => sum + (f.set.durationSec ?? 0), 0) }
  })
}

/** Weeks in a row with a workout. This week counts once it has one, so the streak survives Monday morning. */
export function weekStreak(workoutDates: string[], today: string): Streak {
  const thisMonday = mondayOf(today)
  const weeks = new Set(workoutDates.map(mondayOf))
  const runEndingAt = (monday: string) => {
    let length = 0
    for (let week = monday; weeks.has(week); week = plusDays(week, -7)) length++
    return length
  }
  let longestWeeks = 0
  for (const week of weeks) if (!weeks.has(plusDays(week, 7))) longestWeeks = Math.max(longestWeeks, runEndingAt(week))
  return {
    weeks: runEndingAt(weeks.has(thisMonday) ? thisMonday : plusDays(thisMonday, -7)),
    thisWeekWorkouts: workoutDates.filter((date) => mondayOf(date) === thisMonday).length,
    longestWeeks,
  }
}

// ---- Muscles ----

/** The regions of the body map, in the order ties are shown */
const REGIONS = ['CHEST', 'FRONT_DELTS', 'SIDE_DELTS', 'REAR_DELTS', 'BICEPS', 'TRICEPS', 'FOREARMS', 'ABS', 'OBLIQUES', 'TRAPS', 'LATS', 'LOWER_BACK', 'GLUTES', 'QUADS', 'HAMSTRINGS', 'CALVES']

const primary = (muscle: string): ExerciseMuscle => ({ muscle, role: 'PRIMARY' })
const secondary = (muscle: string): ExerciseMuscle => ({ muscle, role: 'SECONDARY' })

/** A custom exercise only has a muscle group, so its muscles are a guess from that */
export function musclesOfGroup(muscleGroup: string | null): ExerciseMuscle[] {
  switch (muscleGroup?.trim().toLowerCase()) {
    case 'chest':
      return [primary('CHEST')]
    case 'back':
      return [primary('LATS'), secondary('TRAPS')]
    case 'legs':
      return [primary('QUADS'), secondary('GLUTES'), secondary('HAMSTRINGS')]
    case 'shoulders':
      return [primary('SIDE_DELTS'), secondary('FRONT_DELTS')]
    case 'arms':
      return [secondary('BICEPS'), secondary('TRICEPS')]
    case 'core':
      return [primary('ABS')]
    default:
      return []
  }
}

/** Sets per muscle: 1 for a main muscle, 0.5 for a helping one */
export function setsPerMuscle(facts: SetFact[]): MuscleStat[] {
  const shares = new Map<string, Map<string, number>>()
  for (const { exercise } of facts) {
    for (const { muscle, role } of exercise.muscles ?? []) {
      const byExercise = shares.get(muscle) ?? new Map<string, number>()
      byExercise.set(exercise.name, (byExercise.get(exercise.name) ?? 0) + (role === 'PRIMARY' ? 1 : 0.5))
      shares.set(muscle, byExercise)
    }
  }
  return [...shares.entries()]
    .map(([muscle, byExercise]) => ({
      muscle,
      sets: round1([...byExercise.values()].reduce((a, b) => a + b, 0)),
      exercises: [...byExercise.entries()].map(([name, sets]) => ({ name, sets: round1(sets) })).sort((a, b) => b.sets - a.sets || byName(a, b)),
    }))
    .sort((a, b) => b.sets - a.sets || REGIONS.indexOf(a.muscle) - REGIONS.indexOf(b.muscle))
}

// ---- End-of-workout summary ----

/**
 * Sets of this workout that beat everything before them, on weight or on estimated 1RM: one per exercise, the
 * strongest. The first time an exercise is ever done is not a record.
 */
export function recordsOfWorkout(facts: SetFact[], workoutId: number): RecapRecord[] {
  const best = new Map<number, { load: number; estimate: number }>()
  const hits = new Map<number, (RecapRecord & { estimate: number }) | null>()
  for (const fact of facts) {
    const { exercise, set, workout, loadKg } = fact
    const estimate = estimateOf(fact)
    const previous = best.get(exercise.id)
    if (workout.id === workoutId && previous) {
      const heavier = loadKg > previous.load
      const known = hits.get(exercise.id) ?? null
      if ((heavier || estimate > previous.estimate) && (!known || estimate > known.estimate || (estimate === known.estimate && loadKg > known.weightKg))) {
        hits.set(exercise.id, { exerciseName: exercise.name, weightKg: round2(loadKg), reps: set.reps, kind: heavier ? 'WEIGHT' : 'ESTIMATED_1RM', estimate })
      } else {
        // Keeps the exercise's place, so records follow the order of the workout
        hits.set(exercise.id, known)
      }
    }
    best.set(exercise.id, { load: Math.max(previous?.load ?? 0, loadKg), estimate: Math.max(previous?.estimate ?? 0, estimate) })
  }
  return [...hits.values()].flatMap((hit) => (hit ? [{ exerciseName: hit.exerciseName, weightKg: hit.weightKg, reps: hit.reps, kind: hit.kind }] : []))
}

/** The last earlier session of the same routine, or else the last one with exactly the same exercises */
export function previousSession(current: WorkoutRow, facts: SetFact[]): { workout: WorkoutRow; volumeKg: number } | null {
  const sessions = [...groupBy(facts, (f) => f.workout.id).values()]
  const exercisesOf = (sets: SetFact[]) => [...new Set(sets.map((f) => f.exercise.id))].sort((a, b) => a - b).join()
  const own = sessions.find((sets) => sets[0].workout.id === current.id)
  const earlier = sessions.filter((sets) => compareWorkouts(sets[0].workout, current) < 0)
  const match =
    (current.routineId != null && earlier.findLast((sets) => sets[0].workout.routineId === current.routineId)) ||
    (own && earlier.findLast((sets) => exercisesOf(sets) === exercisesOf(own)))
  return match ? { workout: match[0].workout, volumeKg: volumeOf(match) } : null
}

// ---- Body weight ----

/** Changes are measured from the newest weigh-in, against one that is at least `days` and at most twice as old */
export function weightHistory(all: { date: string; weightKg: number }[], days: number, today: string): WeightHistory {
  const newestFirst = [...all].sort((a, b) => (a.date < b.date ? 1 : -1))
  const latest = newestFirst[0]
  if (!latest) return { entries: [], latest: null, change7d: null, change30d: null, average7d: null }
  const age = (date: string) => daysBetween(date, latest.date)
  const change = (window: number) => {
    const baseline = newestFirst.find((e) => age(e.date) >= window && age(e.date) <= 2 * window)
    return baseline ? Math.sign(latest.weightKg - baseline.weightKg) * round2(Math.abs(latest.weightKg - baseline.weightKg)) : null
  }
  const lastWeek = newestFirst.filter((e) => age(e.date) < 7)
  const windowStart = plusDays(today, 1 - days)
  return {
    entries: newestFirst.filter((e) => e.date >= windowStart).reverse(),
    latest,
    change7d: change(7),
    change30d: change(30),
    average7d: round2(lastWeek.reduce((sum, e) => sum + e.weightKg, 0) / lastWeek.length),
  }
}
