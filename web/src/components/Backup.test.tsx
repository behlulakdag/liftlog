// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BackupNotice } from './Backup'

vi.mock('../local', () => ({
  runBackup: () => Promise.resolve(),
  useBackupStatus: () => ({ running: false, error: new Error('offline'), lastBackupAt: null, hasNewChanges: false, imported: false }),
}))

const credentials = { email: 'device-22222222-2222-4222-8222-222222222222@liftlog.device', password: 'x' }

afterEach(() => {
  cleanup()
  localStorage.removeItem('liftlog.device')
})

describe('BackupNotice while the server is down', () => {
  it('says that earlier workouts are still to come on an account that may have some', () => {
    localStorage.setItem('liftlog.device', JSON.stringify(credentials))
    render(<BackupNotice />)
    expect(screen.getByTestId('import-notice')).toBeTruthy()
  })

  it('does not worry someone who has just started', () => {
    localStorage.setItem('liftlog.device', JSON.stringify({ ...credentials, madeHere: true }))
    render(<BackupNotice />)
    expect(screen.queryByTestId('import-notice')).toBeNull()
  })
})
