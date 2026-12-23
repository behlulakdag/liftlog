import { AppError, type RequestOptions } from '../api/client'
import type { LocalDb } from './db'
import { applyWaitingChanges, convertLegacy, exerciseIdMap, OUTBOX_KEY, type LegacyData, type WaitingChange } from './importLegacy'
import { factsOf } from './localServer'
import { mergeTables } from './merge'
import { TABLE_NAMES, type Tables } from './schema'
import { bestEstimate, volumeOf, type SetFact } from './stats'

/**
 * Keeps a copy of the phone's data on the server, about once a day. The app never waits for it: with the server
 * down for a week, the only difference is an older copy.
 *
 * Saving names the revision this phone last saw. If another device saved in between, the server refuses, and the
 * other copy is merged in before trying again.
 */

const FORMAT = 1
const BACKUP_EVERY_MS = 20 * 60 * 60 * 1000
const MAX_ATTEMPTS = 4
/** The lifts friends compare, by their built-in names */
const COMPARED_LIFTS = ['Bench Press', 'Squat', 'Deadlift', 'Overhead Press']

export interface BackupStatus {
  running: boolean
  error: unknown
  /** null until the first copy */
  lastBackupAt: number | null
  /** Changes made since the last copy */
  hasNewChanges: boolean
  /** False until the server was asked once for older data; a new phone is empty until then */
  imported: boolean
}

interface BackupResponse {
  revision: number
  data: string | null
  legacy?: LegacyData
}

export interface BackupOptions {
  db: LocalDb
  remote: <T>(path: string, options?: RequestOptions) => Promise<T>
  /** Data from another device or from the old server arrived, so what is on screen may be out of date */
  onMerged?: () => void
  now?: () => number
}

/** The numbers for the group comparison; the server stores them beside the copy it cannot read. */
export function trainingFacts(tables: Tables) {
  const facts = factsOf(tables)
  const byWorkout = new Map<number, SetFact[]>()
  for (const fact of facts) byWorkout.set(fact.workout.id, [...(byWorkout.get(fact.workout.id) ?? []), fact])
  const best: Record<string, number> = {}
  for (const name of COMPARED_LIFTS) {
    const estimate = bestEstimate(facts.filter((f) => !f.exercise.custom && f.exercise.name === name))
    if (estimate !== null) best[name] = estimate
  }
  const profile = tables.settings.find((s) => s.id === 'profile' && !s.deleted)
  return {
    displayName: profile?.id === 'profile' ? profile.displayName : null,
    workouts: tables.workouts
      .filter((w) => !w.deleted)
      .map((w) => {
        const own = byWorkout.get(w.id) ?? []
        return { date: w.workoutDate, sets: own.length, volumeKg: volumeOf(own) }
      }),
    best,
  }
}

function parseCopy(data: string | null): Partial<Tables> {
  if (data === null) return {}
  const copy = JSON.parse(data) as { format: number; tables: Partial<Tables> }
  // Written by a newer app on another device: merging what we do not understand could lose data
  if (copy.format > FORMAT) throw new AppError('unknown')
  return copy.tables
}

function waitingChanges(): WaitingChange[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(OUTBOX_KEY) ?? '[]')
    return Array.isArray(parsed) ? (parsed as WaitingChange[]) : []
  } catch {
    return []
  }
}

export class Backup {
  private readonly db: LocalDb
  private readonly remote: BackupOptions['remote']
  private readonly onMerged: () => void
  private readonly now: () => number
  private current: Promise<void> | null = null
  private listeners = new Set<() => void>()
  private state: BackupStatus = { running: false, error: null, lastBackupAt: null, hasNewChanges: false, imported: true }

  constructor({ db, remote, onMerged = () => {}, now = Date.now }: BackupOptions) {
    this.db = db
    this.remote = remote
    this.onMerged = onMerged
    this.now = now
    db.onChange(() => void this.refresh())
    void this.refresh()
  }

  // Arrow functions, so React can subscribe with them directly
  readonly status = () => this.state
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  private publish(change: Partial<BackupStatus>) {
    this.state = { ...this.state, ...change }
    this.listeners.forEach((listener) => listener())
  }

  private async refresh() {
    try {
      const { meta } = await this.db.read()
      this.publish({ lastBackupAt: meta.lastBackupAt, hasNewChanges: meta.changeSeq !== meta.backedUpSeq, imported: meta.revision !== null })
    } catch {
      // Only the status line depends on this
    }
  }

  /** Runs when it is due, or right away with `force`. Calls made while one runs share it. Never rejects. */
  run(force = false): Promise<void> {
    this.current ??= this.attempt(force).finally(() => (this.current = null))
    return this.current
  }

  private async attempt(force: boolean) {
    try {
      const { meta } = await this.db.read()
      const due = meta.revision === null || meta.lastBackupAt === null || this.now() - meta.lastBackupAt >= BACKUP_EVERY_MS
      if (!due && !force) return
      this.publish({ running: true, error: null })
      if (meta.revision === null) await this.pull(true)
      await this.exchange()
      this.publish({ running: false })
    } catch (error) {
      this.publish({ running: false, error })
    }
    await this.refresh()
  }

  private async exchange() {
    for (let attempt = 1; ; attempt++) {
      const { tables, meta } = await this.db.read()
      if (meta.changeSeq === meta.backedUpSeq) {
        // Nothing of our own to send; another device may still have saved something
        await this.pull(false)
        const after = (await this.db.read()).meta
        if (after.changeSeq === after.backedUpSeq) return
        continue
      }
      try {
        const data = JSON.stringify({ format: FORMAT, tables })
        const saved = await this.remote<{ revision: number }>('/api/v1/backup', {
          method: 'PUT',
          body: { baseRevision: meta.revision ?? 0, data, training: trainingFacts(tables) },
        })
        // Changes made while this was on its way have a higher number and stay "not yet copied"
        await this.db.write((_, m) => void Object.assign(m, { revision: saved.revision, backedUpSeq: meta.changeSeq, lastBackupAt: this.now() }))
        return
      } catch (error) {
        const refused = error instanceof AppError && error.kind === 'conflict'
        if (!refused || attempt >= MAX_ATTEMPTS) throw error
        await this.pull(false)
      }
    }
  }

  /** Brings in the server's copy, and the first time also what was logged before the phone kept its own data. */
  private async pull(first: boolean) {
    const { meta } = await this.db.read()
    const answer = await this.remote<BackupResponse | undefined>(first ? '/api/v1/backup?legacy=true' : `/api/v1/backup?since=${meta.revision ?? 0}`)
    if (!answer) {
      await this.db.write((_, m) => void Object.assign(m, { lastBackupAt: this.now() }))
      return
    }
    const copy = parseCopy(answer.data)
    const waiting = first ? waitingChanges() : []
    await this.db.write(
      (tables, m) => {
        const wasClean = m.changeSeq === m.backedUpSeq
        let merged = mergeTables(tables, copy)
        if (answer.legacy) merged = mergeTables(merged, convertLegacy(answer.legacy))
        if (answer.legacy && waiting.length > 0) applyWaitingChanges(merged, waiting, exerciseIdMap(answer.legacy), this.now())
        for (const name of TABLE_NAMES) (tables[name] as unknown) = merged[name]
        m.revision = answer.revision
        // Taking over the server's copy as it is leaves nothing to send back
        const sameAsServer = wasClean && !answer.legacy
        if (!sameAsServer) m.changeSeq += 1
        else m.lastBackupAt = this.now()
      },
      { countsAsChange: false },
    )
    if (waiting.length > 0) localStorage.removeItem(OUTBOX_KEY)
    this.onMerged()
  }
}

/** Gives a new account everything this phone has; its first backup then sends it all. */
export async function copyData(from: LocalDb, to: LocalDb) {
  const { tables } = await from.read()
  await to.write((target) => {
    for (const name of TABLE_NAMES) (target[name] as unknown) = tables[name]
  })
}
