import { useEffect } from 'react'
import { androidShell } from '../lib/androidShell'

/**
 * Keeps the screen on while a workout is being done. Phones otherwise lock during a rest, and a locked iPhone
 * neither shows the countdown nor lets the page beep. Where it is not supported nothing happens.
 */
export function useWakeLock() {
  useEffect(() => {
    const shell = androidShell()
    if (shell) {
      shell.keepScreenOn(true)
      return () => shell.keepScreenOn(false)
    }
    if (!('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let gone = false
    const request = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const granted = await navigator.wakeLock.request('screen')
        if (gone) void granted.release()
        else lock = granted
      } catch {
        // Refused in battery saver mode; the phone then locks as usual
      }
    }
    void request()
    // The system drops the lock whenever the app goes to the background
    document.addEventListener('visibilitychange', request)
    return () => {
      gone = true
      document.removeEventListener('visibilitychange', request)
      void lock?.release()
    }
  }, [])
}
