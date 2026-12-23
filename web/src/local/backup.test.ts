import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { AppError, type RequestOptions } from '../api/client'
import type { WorkoutDetail } from '../api/types'
import { Backup, copyData, trainingFacts } from './backup'
import { LocalDb } from './db'
import { OUTBOX_KEY, type LegacyData } from './importLegacy'
import { createLocalServer } from './localServer'

const DAY = 24 * 60 * 60 * 1000
const TODAY = '2026-12-23'

const emptyLegacy = (): LegacyData => ({
  profile: { displayName: null, heightCm: null, bodyWeightKg: null, shareTraining: false, calorieGoalKcal: null, proteinGoalG: null, waterGoalMl: null, glassMl: 250, blockStart: null, blockWeeks: null, weightGoalKg: null, weightGoalStartKg: null },
  avatar: null, exercises: [], routines: [], workouts: [], sets: [], foodEntries: [], water: [], weights: [], goals: [],
})

/** The backup endpoint's rules in a few lines */
class FakeServer {
  revision = 0
  data: string | null = null
  legacy = emptyLegacy()
  down = false
  calls: string[] = []

  request = async <T>(path: string, { method = 'GET', body }: RequestOptions = {}): Promise<T> => {
    this.calls.push(method)
    if (this.down) throw new AppError('server')
    if (method === 'PUT') {
      const { baseRevision, data } = body as { baseRevision: number; data: string }
      if (baseRevision !== this.revision) throw new AppError('conflict')
      this.data = data
      return { revision: ++this.revision } as T
    }
    const query = new URL(path, 'http://x').searchParams
    const legacy = query.get('legacy') === 'true'
    if (!legacy && Number(query.get('since')) === this.revision) return undefined as T
    return { revision: this.revision, data: this.data, ...(legacy && { legacy: this.legacy }) } as T
  }
}

let devices = 0
function device(server: FakeServer) {
  const clock = { now: Date.now() }
  const db = new LocalDb(`backup-${++devices}`)
  const backup = new Backup({ db, remote: server.request, now: () => clock.now })
  const handler = createLocalServer({ db, remote: server.request, today: () => TODAY })
  const send = <T>(method: string, path: string, body?: unknown) => handler(`/api/v1${path}`, { method, body }) as Promise<T>
  const notes = async () => (await send<{ content: { notes: string | null }[] }>('GET', '/workouts')).content.map((w) => w.notes).sort()
  return { db, backup, send, clock, notes }
}
const workout = (notes: string) => ['POST', '/workouts', { workoutDate: TODAY, notes }] as const

describe('backup', () => {
  beforeEach(() => localStorage.clear())

  it('copies once, then only after about a day, and at once when asked', async () => {
    const server = new FakeServer()
    const phone = device(server)
    await phone.send(...workout('A'))
    await phone.backup.run()
    expect(server.revision).toBe(1)

    await phone.send(...workout('B'))
    await phone.backup.run()
    expect(server.revision).toBe(1)
    await phone.backup.run(true)
    expect(server.revision).toBe(2)

    await phone.send(...workout('C'))
    phone.clock.now += DAY
    await phone.backup.run()
    expect(server.revision).toBe(3)
  })

  it('leaves the app working while the server is down and catches up later', async () => {
    const server = new FakeServer()
    server.down = true
    const phone = device(server)
    await phone.backup.run()
    await phone.send(...workout('A'))
    expect(phone.backup.status().error).toBeInstanceOf(AppError)
    expect(await phone.notes()).toEqual(['A'])

    server.down = false
    await phone.backup.run()
    expect(server.data).toContain('"A"')
    expect(phone.backup.status()).toMatchObject({ error: null, hasNewChanges: false, imported: true })
  })

  it('brings two devices together without losing either side', async () => {
    const server = new FakeServer()
    const [a, b] = [device(server), device(server)]
    await a.backup.run()
    await b.backup.run()
    await a.send(...workout('from A'))
    await b.send(...workout('from B'))
    await a.backup.run(true)
    await b.backup.run(true) // refused first, merges, then saves
    await a.backup.run(true) // has nothing new itself, only fetches
    expect(await a.notes()).toEqual(['from A', 'from B'])
    expect(await b.notes()).toEqual(['from A', 'from B'])
  })

  it('does not send the same data back and forth', async () => {
    const server = new FakeServer()
    const [a, b] = [device(server), device(server)]
    await a.send(...workout('A'))
    await a.backup.run()
    await b.backup.run()
    const { revision } = server
    for (const phone of [a, b, a, b]) await phone.backup.run(true)
    expect(server.revision).toBe(revision)
  })

  it('counts a change made during the copy as still to be sent', async () => {
    const server = new FakeServer()
    const phone = device(server)
    await phone.backup.run()
    await phone.send(...workout('A'))
    const request = server.request
    let interrupted = false
    server.request = request
    const backup = new Backup({
      db: phone.db,
      remote: async (path, options) => {
        if (options?.method === 'PUT' && !interrupted) {
          interrupted = true
          await phone.send(...workout('B'))
        }
        return request(path, options)
      },
    })
    await backup.run(true)
    expect(backup.status().hasNewChanges).toBe(true)
    await backup.run(true)
    expect(server.data).toContain('"B"')
  })

  it('imports what was logged on the old server, with exercises matched by name', async () => {
    const server = new FakeServer()
    server.legacy = {
      ...emptyLegacy(),
      profile: { ...emptyLegacy().profile, displayName: 'Behlül', bodyWeightKg: 82.4 },
      exercises: [
        { id: 501, name: 'Bench Press', muscleGroup: 'Chest', bodyweight: false, custom: false },
        { id: 502, name: 'Garage Press', muscleGroup: 'Shoulders', bodyweight: false, custom: true },
      ],
      routines: [{ id: 3, name: 'Push', exercises: [{ exerciseId: 502, sets: 3, targetReps: 8 }] }],
      workouts: [{ id: 7, workoutDate: '2026-12-20', notes: 'Push', routineId: 3 }],
      sets: [
        { id: 70, workoutId: 7, exerciseId: 501, setOrder: 1, reps: 5, weightKg: 100, rpe: null },
        { id: 71, workoutId: 7, exerciseId: 502, setOrder: 2, reps: 8, weightKg: 30, rpe: null },
      ],
    }
    // Logged without signal in the previous version: one the server got after all, one it never saw, and an edit
    localStorage.setItem(
      OUTBOX_KEY,
      JSON.stringify([
        { kind: 'create', workoutId: 7, localSetId: -1, inFlight: true, expectedSetOrder: 2, body: { exerciseId: 502, reps: 8, weightKg: 30, rpe: null } },
        { kind: 'create', workoutId: 7, localSetId: -2, body: { exerciseId: 501, reps: 3, weightKg: 105, rpe: null } },
        { kind: 'update', workoutId: 7, setId: 70, body: { exerciseId: 501, reps: 6, weightKg: 100, rpe: null } },
      ]),
    )
    const phone = device(server)
    await phone.backup.run()
    const detail = await phone.send<WorkoutDetail>('GET', '/workouts/7')
    expect(detail.sets.map((s) => [s.exerciseName, s.reps, s.weightKg])).toEqual([['Bench Press', 6, 100], ['Garage Press', 8, 30], ['Bench Press', 3, 105]])
    expect(await phone.send('GET', '/profile')).toMatchObject({ displayName: 'Behlül', bodyWeightKg: 82.4 })
    expect(localStorage.getItem(OUTBOX_KEY)).toBeNull()

    // A second device that asks for the same old data must not bring back what was deleted since
    await phone.send('DELETE', '/workouts/7')
    await phone.backup.run(true)
    const second = device(server)
    await second.backup.run()
    expect(await second.notes()).toEqual([])
    expect(await second.send('GET', '/routines')).toHaveLength(1)
  })

  it('refuses a copy written by a newer version instead of damaging it', async () => {
    const server = new FakeServer()
    server.revision = 4
    server.data = JSON.stringify({ format: 99, tables: {} })
    const phone = device(server)
    await phone.send(...workout('A'))
    await phone.backup.run()
    expect(phone.backup.status().error).not.toBeNull()
    expect(server.calls).not.toContain('PUT')
  })

  it('hands a new account everything the phone has', async () => {
    const server = new FakeServer()
    const [old, fresh] = [device(server), device(new FakeServer())]
    await old.send(...workout('A'))
    await copyData(old.db, fresh.db)
    await fresh.backup.run()
    expect(await fresh.notes()).toEqual(['A'])
  })

  it('sends friends only counts, volume and best lifts', async () => {
    const phone = device(new FakeServer())
    const { id } = await phone.send<WorkoutDetail>(...workout('private note'))
    await phone.send('POST', `/workouts/${id}/sets`, { exerciseId: 1, weightKg: 100, reps: 5, rpe: null })
    const { tables } = await phone.db.read()
    expect(trainingFacts(tables)).toEqual({ displayName: null, workouts: [{ date: TODAY, sets: 1, volumeKg: 500 }], best: { Squat: 116.67 } })
  })
})
