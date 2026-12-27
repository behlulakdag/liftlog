import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { keepsKeyboard } from './keyboard'

interface StepperProps {
  label: string
  /** Shown between the buttons; ignored when `onType` makes the value an input */
  value: ReactNode
  onMinus: () => void
  onPlus: () => void
  minusLabel: string
  plusLabel: string
  minusDisabled?: boolean
  plusDisabled?: boolean
  /** Lets the value be typed as well (for a first weight that is far from 0) */
  onType?: { text: string; inputMode: 'decimal' | 'numeric'; onChange: (text: string) => void }
  invalid?: boolean
  /** Typing starts right away and replaces the old value, for a number the user just tapped */
  typing?: boolean
}

/** Large − value + control: the buttons sit as raised tabs on the value's pill, so no keyboard is needed. */
export function Stepper({ label, value, onMinus, onPlus, minusLabel, plusLabel, minusDisabled, plusDisabled, onType, invalid, typing }: StepperProps) {
  const input = useRef<HTMLInputElement>(null)
  // Before the browser paints, so it still counts as part of the tap: the iPhone opens the keyboard only then
  useLayoutEffect(() => {
    if (!typing) return
    input.current?.focus()
    input.current?.select()
  }, [typing])

  return (
    <div className={invalid ? 'stepper invalid' : 'stepper'} role="group" aria-label={label}>
      <button type="button" {...keepsKeyboard} onClick={onMinus} disabled={minusDisabled} aria-label={minusLabel}>
        −
      </button>
      {onType ? (
        <input
          ref={input}
          className="stepper-value stepper-input num"
          aria-label={label}
          inputMode={onType.inputMode}
          autoComplete="off"
          value={onType.text}
          onChange={(event) => onType.onChange(event.target.value)}
        />
      ) : (
        <span className="stepper-value num" aria-live="polite">
          {value}
        </span>
      )}
      <button type="button" {...keepsKeyboard} onClick={onPlus} disabled={plusDisabled} aria-label={plusLabel}>
        +
      </button>
    </div>
  )
}
