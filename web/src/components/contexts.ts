import { createContext, useContext } from 'react'

export interface ToastOptions {
  message: string
  actionLabel?: string
  onAction?: () => void
  /** Runs when the toast disappears without the action being pressed (e.g. commit a deferred delete). */
  onTimeout?: () => void
  durationMs?: number
}

/** Shows a message and returns a way to take that message back (does nothing once it is gone). */
export type ShowToast = (options: ToastOptions) => void | (() => void)

export const ToastContext = createContext<ShowToast>(() => {})
export const useToast = () => useContext(ToastContext)

export interface RestTimerApi {
  start: () => void
  stop: () => void
}

/** Starting and stopping only; apart from the clock so a page that just starts it is not redrawn every tick */
export const RestTimerContext = createContext<RestTimerApi>({ start: () => {}, stop: () => {} })
export const useRestTimer = () => useContext(RestTimerContext)

export interface RestClock {
  /** Whole seconds left; null when nobody is resting (or the rest has just ended) */
  secondsLeft: number | null
  /** How long a rest lasts: the user's own choice, remembered from −15 and +15 */
  length: number
  /** The rest ran out a moment ago */
  justEnded: boolean
  adjust: (deltaSeconds: number) => void
}

export const RestClockContext = createContext<RestClock>({ secondsLeft: null, length: 90, justEnded: false, adjust: () => {} })
export const useRestClock = () => useContext(RestClockContext)

export interface ConfirmOptions {
  /** Defaults to the generic "Delete this?" question */
  title?: string
  /** The thing being acted on, on its own line so the user sees exactly what goes (a routine name, "Bench Press #3") */
  item?: string
  /** What happens afterwards, e.g. "Past workouts stay." */
  message?: string
  /** Defaults to "Delete" */
  confirmLabel?: string
  /** 'danger' (default) paints the confirm button red; 'neutral' is for confirms that remove nothing */
  tone?: 'danger' | 'neutral'
}

/** Resolves true only when the confirm button is pressed; cancel, Escape and a backdrop tap resolve false. */
export type ConfirmFn = (options?: ConfirmOptions) => Promise<boolean>

export const ConfirmContext = createContext<ConfirmFn | null>(null)

export function useConfirm(): ConfirmFn {
  const confirm = useContext(ConfirmContext)
  // Failing loudly beats a silent default: without the provider a delete would either skip the question or never run
  if (!confirm) throw new Error('useConfirm must be used inside <ConfirmProvider>')
  return confirm
}
