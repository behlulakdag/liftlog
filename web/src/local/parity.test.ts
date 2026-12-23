// @vitest-environment node
import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import type { Exercise, FoodEntry, WorkoutDetail, WorkoutSet } from '../api/types'
import { plusDays } from './dates'
import { LocalDb } from './db'
import { createLocalServer } from './localServer'

/**
 * Sends the same requests to the real API and to the phone's own server and expects the same answers. Runs only
 * when an API is there to compare with (a fresh database, any local port):
 *     VITE_PARITY_API=http://localhost:8080 npx vitest run src/local/parity.test.ts
 */
const API = import.meta.env.VITE_PARITY_API as string | undefined

type Send = (method: string, path: string, body?: unknown) => Promise<unknown>

/** Ids are handed out differently on purpose; everything else must match */
function withoutIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutIds)
  if (value === null || typeof value !== 'object') return value ?? null
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !/^(id|routineId|exerciseId|workoutId|previousWorkoutId|favorite|timesUsed|lastUsed)$/.test(key))
      .map(([key, v]) => [key, withoutIds(v)]),
  )
}

async function scenario(send: Send, today: string): Promise<Record<string, unknown>> {
  const answers: Record<string, unknown> = {}
  const exercises = (await send('GET', '/exercises')) as Exercise[]
  answers.exercises = exercises
  const id = (name: string) => exercises.find((e) => e.name === name)!.id

  await send('PUT', '/profile', { displayName: ' Test ', heightCm: 181.5, bodyWeightKg: 82.4 })
  const custom = (await send('POST', '/exercises', { name: 'Garage Press', muscleGroup: 'Shoulders', bodyweight: false })) as Exercise
  answers.custom = custom
  const routine = (await send('POST', '/routines', {
    name: 'Push',
    exercises: [
      { exerciseId: id('Bench Press'), sets: 3, targetReps: 8 },
      { exerciseId: id('Pull-up'), sets: 2, targetReps: 6 },
    ],
  })) as { id: number }

  const set = (exerciseId: number, weightKg: number, reps: number, rpe: number | null = null) => ({ exerciseId, weightKg, reps, rpe })
  const run = (durationSec: number, distanceM: number | null) => ({ ...set(id('Running'), 0, 1), durationSec, distanceM, calories: 300 })
  const workouts: { daysAgo: number; routine?: boolean; sets: unknown[] }[] = [
    { daysAgo: 40, sets: [set(id('Squat'), 100, 5), set(id('Squat'), 102.5, 5), set(custom.id, 32.75, 11)] },
    { daysAgo: 21, routine: true, sets: [set(id('Bench Press'), 72.5, 8, 8.5), set(id('Bench Press'), 72.5, 7), set(id('Pull-up'), 0, 9)] },
    { daysAgo: 14, routine: true, sets: [set(id('Bench Press'), 75, 6), set(id('Pull-up'), 10, 4), set(id('Pull-up'), 0, 12), run(1815, 5200)] },
    { daysAgo: 7, sets: [set(id('Squat'), 102.5, 6), set(id('Squat'), 60, 20), set(custom.id, 35, 8), run(900, null), run(600, 1500)] },
    { daysAgo: 0, routine: true, sets: [set(id('Pull-up'), 12.5, 4), set(id('Bench Press'), 77.5, 5), set(id('Bench Press'), 70, 12)] },
  ]
  const details: WorkoutDetail[] = []
  for (const [i, w] of workouts.entries()) {
    const workoutDate = plusDays(today, -w.daysAgo)
    const created = (await (w.routine
      ? send('POST', `/routines/${routine.id}/start`, { workoutDate })
      : send('POST', '/workouts', { workoutDate, notes: i === 0 ? '  Legs ' : null }))) as WorkoutDetail
    const added: unknown[] = []
    for (const s of w.sets) added.push(await send('POST', `/workouts/${created.id}/sets`, s))
    answers[`added ${i}`] = added
    details.push((await send('GET', `/workouts/${created.id}`)) as WorkoutDetail)
  }
  answers.details = details
  const edited = details[3].sets[1] as WorkoutSet
  answers.edited = await send('PUT', `/sets/${edited.id}`, set(id('Squat'), 105, 3, 9))
  await send('DELETE', `/sets/${details[0].sets[0].id}`)

  answers.workouts = await send('GET', '/workouts?page=0&size=3')
  answers.workoutsPage2 = await send('GET', '/workouts?page=1&size=3')
  answers.recaps = await Promise.all(details.map((d) => send('GET', `/workouts/${d.id}/summary`)))
  answers.prs = await send('GET', '/stats/prs')
  answers.progress = await send('GET', `/stats/progress?exerciseId=${id('Pull-up')}`)
  answers.streak = await send('GET', '/stats/streak')
  answers.cardio = await send('GET', '/stats/cardio')
  answers.volume = await send('GET', '/stats/volume?weeks=8')
  for (const days of [1, 7, 30]) answers[`muscles ${days}`] = await send('GET', `/stats/muscles?days=${days}&today=${today}`)
  answers.fromWorkout = await send('POST', `/routines/from-workout/${details[3].id}`, {})
  answers.routines = await send('GET', '/routines')

  const food = (name: string, daysAgo: number, grams?: number) => ({ entryDate: plusDays(today, -daysAgo), name, caloriesKcal: 215, proteinG: 20.3, carbsG: name === 'Ayran' ? null : 11.1, fatG: 7.7, grams })
  const entries: FoodEntry[] = []
  for (const f of [food('Tavuk', 1, 180), food('Ayran', 1), food('Tavuk', 0, 180), food('Pilav', 0)]) entries.push((await send('POST', '/nutrition/entries', f)) as FoodEntry)
  answers.copied = await send('POST', `/nutrition/days/${today}/copy-from/${plusDays(today, -1)}`)
  await send('DELETE', `/nutrition/entries/${entries[3].id}`)
  answers.goals = await send('PUT', '/nutrition/goals', { calorieGoalKcal: 2600, proteinGoalG: null })
  answers.day = await send('GET', `/nutrition/days/${today}`)
  answers.frequent = await send('GET', '/nutrition/frequent')
  await send('POST', `/water/days/${today}/add`, { deltaMl: 500 })
  answers.water = await send('POST', `/water/days/${today}/add`, { deltaMl: -900 })
  answers.waterSettings = await send('PUT', `/water/days/${today}/settings`, { goalMl: 2500, glassMl: 330 })

  for (const [daysAgo, weightKg] of [[45, 84.1], [33, 83.9], [9, 83.05], [5, 82.7], [2, 82.95]]) await send('PUT', `/weight/${plusDays(today, -daysAgo)}`, { weightKg })
  answers.weight30 = await send('GET', `/weight?days=30&today=${today}`)
  await send('DELETE', `/weight/${today}`)
  answers.weight90 = await send('GET', `/weight?days=90&today=${today}`)
  answers.profile = await send('GET', '/profile')

  await send('PUT', `/program/block?today=${today}`, { startDate: plusDays(today, -15), weeks: 12 })
  await send('PUT', `/program/goals/${id('Bench Press')}?today=${today}`, { targetKg: 95 })
  await send('PUT', `/program/goals/${id('Pull-up')}?today=${today}`, { targetKg: 25 })
  answers.program = await send('PUT', `/program/weight-goal?today=${today}`, { targetKg: 80 })
  await send('DELETE', `/program/goals/${id('Pull-up')}`)
  await send('DELETE', `/workouts/${details[1].id}`)
  await send('DELETE', `/routines/${routine.id}`)
  answers.programAfter = await send('GET', `/program?today=${today}`)
  answers.recapAfter = await send('GET', `/workouts/${details[4].id}/summary`)
  answers.foods = await send('GET', '/foods')
  return answers
}

describe.skipIf(!API)('the phone answers like the API', () => {
  it('gives the same answers to the same requests', async () => {
    const now = new Date()
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

    let token = ''
    const overNetwork: Send = async (method, path, body) => {
      const response = await fetch(`${API}/api/v1${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`)
      return response.status === 204 ? undefined : response.json()
    }
    token = ((await overNetwork('POST', '/auth/register', { email: `parity-${crypto.randomUUID()}@liftlog.test`, password: crypto.randomUUID() })) as { token: string }).token

    const server = createLocalServer({ db: new LocalDb('parity'), remote: () => Promise.reject(new Error('no network')), today: () => today })
    const onPhone: Send = (method, path, body) => server(`/api/v1${path}`, { method, body }) ?? Promise.reject(new Error(`not answered on the phone: ${method} ${path}`))

    const [expected, actual] = await Promise.all([scenario(overNetwork, today), scenario(onPhone, today)])
    for (const key of Object.keys(expected)) {
      const strip = (value: unknown) => {
        const plain = withoutIds(value) as Record<string, unknown>
        // The photo's version is a time, and the profile's own id is an account id
        if (key === 'profile') delete plain.avatarVersion
        return plain
      }
      expect.soft(strip(actual[key]), key).toEqual(strip(expected[key]))
    }
  })
})
