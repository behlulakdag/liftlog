import { useState } from 'react'
import { t } from '../../lib/i18n'

const SHOWN = 6
/** Numbers shown below last time's, since a set more often drops a rep or two than gains five */
const BELOW = 3

interface RepsStripProps {
  /** Last time's reps (or the target): outlined, so it stays findable after another number was chosen */
  expected: number | null
  /** What the save button will write: filled */
  chosen: number | null
  disabled: boolean
  onChoose: (reps: number) => void
}

/** Six numbers to choose from; saving is the button under it. Give it a key per set, so it opens around that set's number. */
export function RepsStrip({ expected, chosen, disabled, onChoose }: RepsStripProps) {
  const [from, setFrom] = useState(() => Math.max(1, (chosen ?? expected ?? 8) - BELOW))
  return (
    <div className="reps-strip">
      <button type="button" className="reps-shift" onClick={() => setFrom(Math.max(1, from - SHOWN))} disabled={from === 1} aria-label={t.smallerNumbers}>
        ‹
      </button>
      {Array.from({ length: SHOWN }, (_, i) => from + i).map((reps) => (
        <button
          type="button"
          key={reps}
          className={['reps-btn', reps === chosen && 'chosen', reps === expected && 'expected'].filter(Boolean).join(' ')}
          onClick={() => onChoose(reps)}
          disabled={disabled}
          aria-label={t.repsCount(reps)}
          aria-pressed={reps === chosen}
        >
          {reps}
        </button>
      ))}
      <button type="button" className="reps-shift" onClick={() => setFrom(Math.min(995, from + SHOWN))} aria-label={t.biggerNumbers}>
        ›
      </button>
    </div>
  )
}
