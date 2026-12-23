import type { HTMLAttributes } from 'react'
import { t } from '../lib/i18n'

/** Six dots at the left edge of a row: hold and drag, or focus and use the arrow keys (see useSortable). */
export function DragHandle({ name, ...handlers }: { name: string } & HTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className="drag-handle" aria-label={t.reorder(name)} {...handlers}>
      <svg width="14" height="20" viewBox="0 0 14 20" fill="currentColor" aria-hidden>
        {[3, 10, 17].flatMap((y) => [3, 11].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.8" />))}
      </svg>
    </button>
  )
}
