// @vitest-environment node
import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import type { Exercise, PlanItem, Routine, WorkoutDetail, WorkoutSet } from '../api/types'
import { LocalDb } from './db'
import { createLocalServer } from './localServer'
import { mergeTables } from './merge'

let databases = 0

function phone(name = `test-${++databases}`) {
  const db = new LocalDb(name)
  const remote = vi.fn(async () => undefined) as never
  const server = createLocalServer({ db, remote, today: () => '2026-12-23' })
  const send = <T>(method: string, path: string, body?: unknown) => server(`/api/v1${path}`, { method, body }) as Promise<T>
  return { db, server, send, remote }
}

const lift = (exerciseId: number, weightKg: number, reps: number) => ({ exerciseId, weightKg, reps, rpe: null })

describe('local server', () => {
  it('leaves League, groups and accounts to the network', () => {
    const { server } = phone()
    for (const path of ['/api/v1/lol/players', '/api/v1/group/training?days=7', '/api/v1/auth/login', '/api/v1/profile/passkeys']) expect(server(path)).toBeNull()
  })

  it('starts a workout from a routine with the weights of the last time, set by set', async () => {
    const { send } = phone()
    const routine = await send<Routine>('POST', '/routines', { name: 'Push', exercises: [{ exerciseId: 1, sets: 3, targetReps: 8 }] })
    const first = await send<WorkoutDetail>('POST', `/routines/${routine.id}/start`, { workoutDate: '2026-12-16' })
    expect((await send<PlanItem[]>('GET', `/workouts/${first.id}/plan`))[0]).toMatchObject({ plannedSets: 3, targetReps: 8, lastSets: [], lastDate: null })
    await send('POST', `/workouts/${first.id}/sets`, lift(1, 80, 8))
    await send('POST', `/workouts/${first.id}/sets`, lift(1, 85, 6))

    const second = await send<WorkoutDetail>('POST', `/routines/${routine.id}/start`)
    const [item] = await send<PlanItem[]>('GET', `/workouts/${second.id}/plan`)
    // Exactly what was lifted: nothing is added on top
    expect(item.lastSets).toEqual([{ weightKg: 80, reps: 8 }, { weightKg: 85, reps: 6 }])
    expect(item.lastDate).toBe('2026-12-16')
  })

  it("lets today's plan change freely without touching the routine", async () => {
    const { send } = phone()
    const routine = await send<Routine>('POST', '/routines', { name: 'Push', exercises: [{ exerciseId: 1, sets: 3, targetReps: 8 }] })
    const workout = await send<WorkoutDetail>('POST', `/routines/${routine.id}/start`)
    await send('PUT', `/workouts/${workout.id}/plan`, [
      { exerciseId: 5, sets: 1, targetReps: null },
      { exerciseId: 1, sets: 5, targetReps: 8 },
    ])
    expect((await send<PlanItem[]>('GET', `/workouts/${workout.id}/plan`)).map((p) => [p.exerciseId, p.plannedSets])).toEqual([[5, 1], [1, 5]])
    expect((await send<Routine[]>('GET', '/routines'))[0].exercises).toHaveLength(1)
  })

  it('remembers favorites and how often an exercise was used', async () => {
    const { send } = phone()
    await send('PUT', '/exercises/3/favorite', { favorite: true })
    const workout = await send<WorkoutDetail>('POST', '/workouts', { workoutDate: '2026-12-20', notes: null })
    await send('POST', `/workouts/${workout.id}/sets`, lift(3, 60, 10))
    await send('POST', `/workouts/${workout.id}/sets`, lift(3, 60, 10))
    const find = async () => (await send<Exercise[]>('GET', '/exercises')).find((e) => e.id === 3)
    expect(await find()).toMatchObject({ favorite: true, timesUsed: 1, lastUsed: '2026-12-20' })
    await send('PUT', '/exercises/3/favorite', { favorite: false })
    expect((await find())!.favorite).toBe(false)
  })

  it('keeps every set when several are saved at the same moment', async () => {
    const { send } = phone()
    const workout = await send<WorkoutDetail>('POST', '/workouts', { workoutDate: '2026-12-23', notes: null })
    // Two connections, like the app open in two tabs
    const other = phone(`test-${databases}`)
    await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 ? other : { send }).send('POST', `/workouts/${workout.id}/sets`, lift(1, 60 + i, 5))))
    const { sets } = await send<WorkoutDetail>('GET', `/workouts/${workout.id}`)
    expect(sets.map((s) => s.setOrder)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  })

  it('saves nothing of a change that fails', async () => {
    const { db } = phone()
    await expect(db.write((tables) => {
      tables.water = [{ id: '2026-12-23', waterMl: 500, updatedAt: 1 }]
      throw new Error('broken')
    })).rejects.toThrow('broken')
    expect((await db.read()).tables.water).toEqual([])
  })

  it('still has the data after the app is closed and opened again', async () => {
    const before = phone()
    await before.send('PUT', '/weight/2026-12-23', { weightKg: 82.5 })
    expect(await phone(`test-${databases}`).send('GET', '/profile')).toMatchObject({ bodyWeightKg: 82.5 })
  })

  it('asks the server before showing training as shared', async () => {
    const { send, remote } = phone()
    ;(remote as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('offline'))
    await expect(send('PUT', '/profile/share-training', { enabled: true })).rejects.toThrow('offline')
    expect(await send('GET', '/profile')).toMatchObject({ shareTraining: false })
    expect(await send('PUT', '/profile/share-training', { enabled: true })).toMatchObject({ shareTraining: true })
  })
})

describe('merging two copies', () => {
  it('keeps what each device added, the later edit, and deletions, whichever copy comes first', async () => {
    const a = phone()
    const workout = await a.send<WorkoutDetail>('POST', '/workouts', { workoutDate: '2026-12-22', notes: 'A' })
    const kept = await a.send<WorkoutSet>('POST', `/workouts/${workout.id}/sets`, lift(1, 60, 5))
    const removed = await a.send<WorkoutSet>('POST', `/workouts/${workout.id}/sets`, lift(1, 65, 5))
    const start = (await a.db.read()).tables
    const b = phone()
    await b.db.write((tables) => void Object.assign(tables, start))
    await new Promise((resolve) => setTimeout(resolve, 5))

    await a.send('DELETE', `/sets/${removed.id}`)
    await b.send('PUT', `/sets/${kept.id}`, lift(1, 62.5, 5))
    await b.send('POST', '/workouts', { workoutDate: '2026-12-23', notes: 'B' })

    const [onA, onB] = [(await a.db.read()).tables, (await b.db.read()).tables]
    const merged = mergeTables(onA, onB)
    expect(merged).toEqual(mergeTables(onB, onA))
    expect(merged.workouts.map((w) => w.notes)).toEqual(['A', 'B'])
    expect(merged.sets.filter((s) => !s.deleted).map((s) => s.weightKg)).toEqual([62.5])
  })
})
