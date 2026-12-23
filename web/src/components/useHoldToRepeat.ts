import { useCallback, useEffect, useRef } from 'react'

const HOLD_MS = 420
const FIRST_INTERVAL_MS = 170
const FASTEST_MS = 45

/**
 * A button that repeats while held, faster and faster, so 40 → 100 kg is one long press and not 24 taps.
 * A short tap stays an ordinary click, which also keeps keyboards and screen readers working.
 */
export function useHoldToRepeat(action: () => void) {
  const latest = useRef(action)
  useEffect(() => {
    latest.current = action
  })
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const repeated = useRef(false)

  const stop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }, [])
  useEffect(() => stop, [stop])

  const begin = () => {
    stop()
    repeated.current = false
    const again = (interval: number) => {
      repeated.current = true
      latest.current()
      timer.current = setTimeout(() => again(Math.max(FASTEST_MS, interval * 0.88)), interval)
    }
    timer.current = setTimeout(() => again(FIRST_INTERVAL_MS), HOLD_MS)
  }

  return {
    onPointerDown: begin,
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    // A long press would otherwise open the phone's own menu
    onContextMenu: (event: { preventDefault: () => void }) => event.preventDefault(),
    onClick: () => {
      stop()
      // The click that ends a long press is not one more step
      if (repeated.current) repeated.current = false
      else latest.current()
    },
  }
}
