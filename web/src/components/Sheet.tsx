import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { t } from '../lib/i18n'
import { closeKeyboard, isTextField, useAboveKeyboard } from './keyboard'

interface SheetProps {
  title: string
  onClose: () => void
  /** Something was typed that is not saved yet: a tap outside no longer closes the sheet, only ✕ does */
  keepOpen?: boolean
  children: ReactNode
}

/**
 * Bottom sheet over a dimmed backdrop. A tap outside closes it, except while typing: then the tap only puts the
 * keyboard away, which is what people mean by it.
 */
export function Sheet({ title, onClose, keepOpen = false, children }: SheetProps) {
  const backdrop = useRef<HTMLDivElement>(null)
  const wasTyping = useRef(false)
  useAboveKeyboard(backdrop)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    // Stop the page behind from scrolling while the sheet is open
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [onClose])

  const onBackdropClick = () => {
    closeKeyboard()
    if (!wasTyping.current && !keepOpen) onClose()
  }

  return createPortal(
    <div
      ref={backdrop}
      className="sheet-backdrop"
      // Asked at press time: by the time of the click the browser has already taken the focus away
      onPointerDown={() => (wasTyping.current = isTextField(document.activeElement))}
      onClick={onBackdropClick}
    >
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="sheet-head">
          <h2 className="sheet-title">{title}</h2>
          <button type="button" className="sheet-close" onClick={onClose} aria-label={t.close}>
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}
