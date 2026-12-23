import { DragHandle } from '../../components/DragHandle'
import { Menu } from '../../components/Menu'
import { Sheet } from '../../components/Sheet'
import { useSortable } from '../../components/useSortable'
import type { PlanItem } from '../../api/types'
import { t } from '../../lib/i18n'
import { moveTo, withRowCount, type WorkoutCard } from '../../lib/routineLogic'

interface ExerciseListSheetProps {
  cards: WorkoutCard[]
  currentId: number | null
  isCardio: (exerciseId: number) => boolean
  onOpen: (exerciseId: number) => void
  onPlanChange: (items: PlanItem[]) => void
  /** null: at the end */
  onAdd: (belowId: number | null) => void
  onRemove: (card: WorkoutCard) => void
  onClose: () => void
}

/** The whole workout behind "Next": jump to an exercise, drag it elsewhere, add or remove one. */
export function ExerciseListSheet({ cards, currentId, isCardio, onOpen, onPlanChange, onAdd, onRemove, onClose }: ExerciseListSheetProps) {
  const items = cards.map((card) => card.item)
  const sortable = useSortable(
    items.map((item) => item.exerciseId),
    (from, to) => onPlanChange(moveTo(items, from, to)),
  )
  return (
    <Sheet title={t.exerciseListTitle} onClose={onClose}>
      <ul className={sortable.dragging === null ? 'exercise-queue' : 'exercise-queue sorting'}>
        {cards.map((card) => {
          const { item, logged, rows } = card
          const cardio = isCardio(item.exerciseId)
          const done = cardio ? logged.length > 0 : rows.length === 0 && logged.length > 0
          const state = [item.exerciseId === currentId && 'current', done && 'done', sortable.dragging === item.exerciseId && 'lifted']
          return (
            <li key={item.exerciseId} {...sortable.itemProps(item.exerciseId)} className={state.filter(Boolean).join(' ')} data-testid={`queue-${item.exerciseId}`}>
              <DragHandle name={item.name} {...sortable.handleProps(item.exerciseId)} />
              <button type="button" className="queue-open" onClick={() => onOpen(item.exerciseId)} aria-current={item.exerciseId === currentId || undefined}>
                <strong>{item.name}</strong>
                <span className="num">{done ? t.exerciseDone : cardio ? t.cardio : `${logged.length} / ${logged.length + rows.length}`}</span>
              </button>
              <Menu
                small
                label={t.exerciseMenu(item.name)}
                items={[
                  { label: t.addExerciseBelow, onSelect: () => onAdd(item.exerciseId) },
                  ...(rows.length > 0 && !cardio ? [{ label: t.fewerSets, onSelect: () => onPlanChange(withRowCount(cards, item.exerciseId, -1)) }] : []),
                  { label: t.removeFromWorkout, danger: true, onSelect: () => onRemove(card) },
                ]}
              />
            </li>
          )
        })}
      </ul>
      <button type="button" className="btn btn-tonal btn-block" onClick={() => onAdd(null)} data-testid="add-exercise">
        + {t.addExercise}
      </button>
    </Sheet>
  )
}
