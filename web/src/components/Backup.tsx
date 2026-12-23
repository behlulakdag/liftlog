import { useEffect } from 'react'
import { accountMadeHere } from '../api/session'
import { errorMessage, formatRelativeTime } from '../lib/format'
import { t } from '../lib/i18n'
import { runBackup, useBackupStatus } from '../local'
import { CloudOffIcon, CloudUploadIcon } from './Icons'

/** Runs the daily copy when the app starts, comes back to the foreground or gets a connection. */
function useBackupSchedule() {
  useEffect(() => {
    void runBackup()
    const onVisible = () => document.visibilityState === 'visible' && void runBackup()
    const onOnline = () => void runBackup()
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
}

/**
 * Shown only on a phone that has not yet been able to ask the server for earlier data: without it an empty list
 * would look like lost workouts. Everything else about the backup stays on the Profile page.
 */
export function BackupNotice() {
  useBackupSchedule()
  const { imported, running, error } = useBackupStatus()
  if (imported || accountMadeHere()) return null
  return (
    <div className={running ? 'sync-status' : 'sync-status offline'} role="status" data-testid="import-notice">
      <span className="sync-status-tile" aria-hidden>
        {running ? <span className="spinner small" /> : <CloudOffIcon size={18} />}
      </span>
      <span className="sync-status-card">
        <strong className="sync-status-title">{running ? t.importRunning : t.importWaiting}</strong>
        <span className="sync-status-count">{t.importHint}</span>
        {!running && error != null && (
          <button className="btn btn-text sync-status-retry" onClick={() => void runBackup(true)}>
            {t.retry}
          </button>
        )}
      </span>
    </div>
  )
}

/** Profile card: when the last copy was made, and a button for making one now. */
export function BackupStatusCard() {
  const { running, error, lastBackupAt, hasNewChanges } = useBackupStatus()
  return (
    <section className="backup-status" aria-labelledby="backup-status-title">
      <span className={error ? 'backup-status-tile failed' : 'backup-status-tile'} aria-hidden>
        {error ? <CloudOffIcon size={20} /> : <CloudUploadIcon size={20} />}
      </span>
      <div className="backup-status-text">
        <h2 id="backup-status-title">{t.backupStatusTitle}</h2>
        <p>{lastBackupAt === null ? t.backupNever : t.backupLast(formatRelativeTime(lastBackupAt))}</p>
        {error != null && !running && <p className="backup-status-error">{errorMessage(error)}</p>}
        {!error && hasNewChanges && lastBackupAt !== null && <p>{t.backupHasNew}</p>}
      </div>
      <button className="btn btn-tonal" onClick={() => void runBackup(true)} disabled={running} data-testid="backup-now">
        {running ? <span className="spinner small" /> : t.backupNow}
      </button>
    </section>
  )
}
