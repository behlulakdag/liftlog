import { useEffect } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { t } from '../lib/i18n'
import { setNavDirection } from '../lib/navDirection'
import { CODE_CHANGED_KEY, RESTORED_KEY } from '../api/session'
import { useToast } from './contexts'
import { BackupNotice } from './Backup'
import { useTabSwipe } from './useTabSwipe'

const tabs = [
  { to: '/', label: t.navWorkouts, end: true },
  { to: '/nutrition', label: t.navNutrition, end: false },
  { to: '/progress', label: t.navProgress, end: false },
  { to: '/game', label: t.navGame, end: false },
  { to: '/profile', label: t.navProfile, end: false },
]

/** Index of the tab owning the current path; detail pages belong to the workouts tab. */
function activeTabIndex(pathname: string): number {
  const index = tabs.findIndex((tab) => tab.to !== '/' && pathname.startsWith(tab.to))
  return index >= 0 ? index : 0
}

export function Layout() {
  const { pathname } = useLocation()
  const toast = useToast()
  useTabSwipe()

  // A restore reloads the page; the name of the restored log is waiting here for one welcome-back toast
  useEffect(() => {
    const restored = sessionStorage.getItem(RESTORED_KEY)
    if (restored !== null) {
      sessionStorage.removeItem(RESTORED_KEY)
      toast({ message: t.restoredToast(restored), durationMs: 5000 })
    } else if (sessionStorage.getItem(CODE_CHANGED_KEY) !== null) {
      // Set when signing in found that a pending new code had reached the server after all
      sessionStorage.removeItem(CODE_CHANGED_KEY)
      toast({ message: t.newCodeDone, durationMs: 6000 })
    }
  }, [toast])
  const activeIndex = activeTabIndex(pathname)
  return (
    <div className="app">
      <BackupNotice />
      <Outlet />
      <nav className="bottom-nav" aria-label="Main">
        <div className="bottom-nav-inner">
          {tabs.map((tab, index) => (
            <NavLink
              key={tab.to}
              to={tab.to}
              end={tab.end}
              viewTransition
              onClick={() => index !== activeIndex && setNavDirection(index > activeIndex ? 'forward' : 'back')}
              className={({ isActive }) => (isActive ? 'nav-item active' : 'nav-item')}>
              {tab.label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}
