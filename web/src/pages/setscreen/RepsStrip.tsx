import { useState } from 'react'
import { t } from '../../lib/i18n'

const SHOWN = 6
/** Numbers shown below last time's, since a set more often drops a rep or two than gains five */
const BELOW = 3

interface RepsStripProps {
  /** Last time's reps (or the target): outlined, not filled, so it never looks already chosen */
  expected: number | null
  /** What a written set holds: filled */
  written: number | null
  disabled: boolean
  onWrite: (reps: number) => void
}

/** Six numbers; one tap writes the set. Give it a key per set, so it opens around that set's number. */
export function RepsStrip({ expected, written, disabled, onWrite }: RepsStripProps) {
  const [from, setFrom] = useState(() => Math.max(1, (written ?? expected ?? 8) - BELOW))
  return (
    <div className="reps-strip">
      <button type="button" className="reps-shift" onClick={() => setFrom(Math.max(1, from - SHOWN))} disabled={from === 1} aria-label={t.smallerNumbers}>
        ‹
      </button>
      {Array.from({ length: SHOWN }, (_, i) => from + i).map((reps) => (
        <button
          type="button"
          key={reps}
          className={reps === written ? 'reps-btn written' : reps === expected ? 'reps-btn expected' : 'reps-btn'}
          onClick={() => onWrite(reps)}
          disabled={disabled}
          aria-label={t.writeReps(reps)}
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
