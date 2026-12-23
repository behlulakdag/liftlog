import { androidShell } from './androidShell'

/** True when running from the home screen rather than a browser tab (iOS standalone mode), and in the Android app. */
export const isStandalone = () =>
  androidShell() !== null || window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
