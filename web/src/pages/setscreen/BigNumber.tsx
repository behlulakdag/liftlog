import { useRef, useState, type Ref } from 'react'
import { useHoldToRepeat } from '../../components/useHoldToRepeat'
import { sanitizeDecimal } from '../../lib/validation'

interface BigNumberProps {
  /** The value as typed; '' while nothing is chosen yet */
  value: string
  /** What is shown while not typing ("Vücut" for a pull-up without added weight) */
  text: string
  unit?: string
  label: string
  typeLabel: string
  minusLabel: string
  plusLabel: string
  minusDisabled?: boolean
  onMinus: () => void
  onPlus: () => void
  onType: (text: string) => void
  /** Lets the screen make room for the keyboard */
  onTypingChange?: (typing: boolean) => void
  /** Keeps only what may be typed; a decimal number by default */
  clean?: (text: string) => string
  error?: string | null
  /** The button that opens the keyboard, so "enter the weight first" can press it for the user */
  typeButton?: Ref<HTMLButtonElement>
}

/** The loudest thing on the screen: − and + for small steps (hold to run), a tap on the number to type it. */
export function BigNumber({ value, text, unit, label, typeLabel, minusLabel, plusLabel, minusDisabled, onMinus, onPlus, onType, onTypingChange, clean = sanitizeDecimal, error, typeButton }: BigNumberProps) {
  // null: not typing. Kept apart from the value, so a half-typed "82." or an emptied field never becomes a weight
  const [draft, setDraft] = useState<string | null>(null)
  const cancelled = useRef(false)
  const minus = useHoldToRepeat(() => !minusDisabled && onMinus())
  const plus = useHoldToRepeat(onPlus)

  const startTyping = () => {
    cancelled.current = false
    setDraft(value)
    onTypingChange?.(true)
  }
  const stopTyping = () => {
    if (draft !== null && draft !== '' && !cancelled.current) onType(draft.replace(/\.$/, ''))
    setDraft(null)
    onTypingChange?.(false)
  }

  const shown = draft ?? text
  return (
    <div className={draft === null ? 'big-number' : 'big-number typing'} role="group" aria-label={label}>
      <button type="button" className="step-btn" {...minus} disabled={minusDisabled} aria-label={minusLabel}>
        −
      </button>
      {draft === null ? (
        <button ref={typeButton} type="button" className="big-number-value" data-length={sizeOf(shown)} onClick={startTyping} aria-label={typeLabel}>
          {shown}
          {unit && <small> {unit}</small>}
        </button>
      ) : (
        <form
          className="big-number-form"
          onSubmit={(event) => {
            event.preventDefault()
            ;(document.activeElement as HTMLElement | null)?.blur()
          }}
        >
          <input
            className="big-number-value"
            data-length={sizeOf(shown)}
            aria-label={label}
            inputMode="decimal"
            enterKeyHint="done"
            autoComplete="off"
            autoFocus
            value={draft}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setDraft(clean(event.target.value))}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return
              cancelled.current = true
              event.currentTarget.blur()
            }}
            onBlur={stopTyping}
          />
        </form>
      )}
      <button type="button" className="step-btn" {...plus} aria-label={plusLabel}>
        +
      </button>
      {error && (
        <span className="big-number-error" role="alert">
          {error}
        </span>
      )}
    </div>
  )
}

// A comma is narrow and letters are wide, so "82,5" still fits large and "Vücut" does not
const sizeOf = (text: string) => (text.length > 5 || /\p{L}/u.test(text) ? 'long' : text.length > 4 ? 'medium' : 'short')
