import { useEffect, type RefObject } from 'react'

/** Closes the phone's keyboard; true when one was open. */
export function closeKeyboard(): boolean {
  const focused = document.activeElement
  if (!(focused instanceof HTMLElement) || !isTextField(focused)) return false
  focused.blur()
  return true
}

const NOT_TYPED = new Set(['checkbox', 'radio', 'button', 'submit', 'file', 'range', 'date'])
export const isTextField = (element: Element | null) =>
  element instanceof HTMLTextAreaElement || (element instanceof HTMLInputElement && !NOT_TYPED.has(element.type))

/** For buttons used while typing (− and +): pressing one leaves the focus, and so the keyboard, where it is. */
export const keepsKeyboard = { onMouseDown: (event: { preventDefault: () => void }) => event.preventDefault() }

/** Smaller differences are browser bars sliding away, not a keyboard */
const KEYBOARD_MIN_PX = 120

/**
 * Keeps an element that covers the screen inside the part above the keyboard. On the iPhone the keyboard lies over
 * the page without the page knowing: "100% height" still means the whole screen, and a Save button at the bottom
 * ends up underneath. Only visualViewport reports what can really be seen.
 */
export function useAboveKeyboard(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const fit = () => {
      const element = ref.current
      if (!element) return
      const covered = window.innerHeight - viewport.height
      const open = covered > KEYBOARD_MIN_PX && viewport.scale <= 1.01
      element.style.top = open ? `${viewport.offsetTop}px` : ''
      element.style.bottom = open ? 'auto' : ''
      element.style.height = open ? `${viewport.height}px` : ''
      element.classList.toggle('keyboard-open', open)
      // The field was scrolled into view for the old size
      if (open && isTextField(document.activeElement)) document.activeElement!.scrollIntoView({ block: 'nearest' })
    }
    fit()
    viewport.addEventListener('resize', fit)
    viewport.addEventListener('scroll', fit)
    return () => {
      viewport.removeEventListener('resize', fit)
      viewport.removeEventListener('scroll', fit)
    }
  }, [ref])
}
