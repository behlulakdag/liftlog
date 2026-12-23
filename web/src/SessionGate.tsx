import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { accountKey, hasDeviceCredentials, renewSessionIfExpiring, session, signInDevice, startFresh } from './api/session'
import { SignedOutScreen, WelcomeScreen } from './components/Recovery'
import { carryDataOver } from './local'

/** A full reload after switching accounts, so nothing from the previous account stays in memory. */
const reloadHome = () => window.location.replace('/')

/**
 * Root gate. The app opens at once on the phone's own data; signing in happens behind it and only matters for
 * backups, League and groups. A device that has never had an account sees the welcome screen first (start or
 * restore), and one whose recovery code was replaced elsewhere is told that its backups have stopped.
 */
export function SessionGate({ children, onRestored = reloadHome }: { children: ReactNode; onRestored?: () => void }) {
  const token = useSyncExternalStore(session.subscribe, session.getToken)
  const signedOut = useSyncExternalStore(session.subscribe, session.isSignedOut)
  const [welcome, setWelcome] = useState(() => !token && !hasDeviceCredentials())
  const [skipped, setSkipped] = useState(false)

  // Once per start: signs in when there is no token, or replaces one near its end
  useEffect(() => {
    if (!welcome && !session.getToken()) signInDevice().catch(() => {})
    else renewSessionIfExpiring()
  }, [welcome])

  if (welcome) {
    const start = () => {
      // Stores the new account's credentials before it calls the server, so Start also works offline
      signInDevice().catch(() => {})
      setWelcome(false)
    }
    return <WelcomeScreen onStart={start} onRestored={onRestored} />
  }
  if (signedOut && !skipped) {
    const startOver = async () => {
      const previous = accountKey()
      startFresh()
      await carryDataOver(previous)
      onRestored()
    }
    return <SignedOutScreen onRestored={onRestored} onStartFresh={() => void startOver()} onSkip={() => setSkipped(true)} />
  }
  return <>{children}</>
}
