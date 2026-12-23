import { useSyncExternalStore } from 'react'
import { configureLocal, remoteRequest } from '../api/client'
import { accountKey } from '../api/session'
import { todayIso } from '../lib/nutrition'
import { Backup, copyData, type BackupStatus } from './backup'
import { LocalDb } from './db'
import { createLocalServer } from './localServer'

/** The signed-in account's data on this phone: its database, the server in front of it, and its backup. */
interface LocalData {
  account: string
  handler: ReturnType<typeof createLocalServer>
  backup: Backup
}

let data: LocalData | null = null
let onMerged = () => {}

/** Follows the account: the first one appears when the user taps Start, before anything has reached the server. */
function current(): LocalData | null {
  const account = accountKey()
  if (!account) return null
  if (data?.account !== account) {
    const db = new LocalDb(account)
    data = {
      account,
      handler: createLocalServer({ db, remote: remoteRequest, today: todayIso }),
      backup: new Backup({ db, remote: remoteRequest, onMerged: () => onMerged() }),
    }
  }
  return data
}

/** Called once at start: from here on the user's own data is read from and written to the phone. */
export function installLocalData(options: { onMerged: () => void }) {
  onMerged = options.onMerged
  configureLocal((path, request) => current()?.handler(path, request) ?? null)
  // Without this the browser may clear the data when the phone runs low on space
  void navigator.storage?.persist?.().catch(() => {})
}

export const runBackup = (force = false) => current()?.backup.run(force) ?? Promise.resolve()

const UNKNOWN: BackupStatus = { running: false, error: null, lastBackupAt: null, hasNewChanges: false, imported: true }

export function useBackupStatus(): BackupStatus {
  // current(), not data: the first screen can render before any request has opened the database
  const backup = current()?.backup
  return useSyncExternalStore(backup?.subscribe ?? (() => () => {}), backup?.status ?? (() => UNKNOWN))
}

/** After startFresh: the new account goes on with the workouts that are on this phone. */
export async function carryDataOver(fromAccount: string) {
  const account = accountKey()
  if (fromAccount && account && account !== fromAccount) await copyData(new LocalDb(fromAccount), new LocalDb(account))
}
