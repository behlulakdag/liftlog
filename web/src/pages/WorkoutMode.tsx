import { useRef, useState, type ReactNode } from 'react'
import type { PlanItem, SetInput, WorkoutSet } from '../api/types'
import { DragHandle } from '../components/DragHandle'
import { Menu } from '../components/Menu'
import { Stepper } from '../components/Stepper'
import { useSortable } from '../components/useSortable'
import { formatKg, formatLoad } from '../lib/format'
import { t } from '../lib/i18n'
import { buildCards, cascadeEdit, lastSetsText, moveTo, stepReps, stepWeight, WEIGHT_STEP_KG, withRowCount, type PlannedRow, type RowValues, type WorkoutCard } from '../lib/routineLogic'
import { sanitizeDecimal, validateSet } from '../lib/validation'

interface WorkoutModeProps {
  plan: PlanItem[]
  /** The workout's visible sets; open rows are the plan minus these */
  sets: WorkoutSet[]
  muscleOf: (exerciseId: number) => string | null
  /** Draws one logged set (tap to edit, swipe to delete) */
  renderSet: (set: WorkoutSet, index: number, exerciseName: string) => ReactNode
  /** Cardio moves have no weight × reps rows: their card opens the set sheet for a time instead */
  isCardio: (exerciseId: number) => boolean
  onLogCardio: (exerciseId: number) => void
  /** Saves one set; resolves once the workout was refetched so the row can disappear */
  onLog: (input: SetInput) => Promise<void>
  /** Another order or another number of sets; affects this workout only, never the routine */
  onPlanChange: (items: PlanItem[]) => void
  onAddBelow: (exerciseId: number) => void
  onRemove: (card: WorkoutCard) => void
}

/** The workout as one card per exercise: its logged sets, then the open rows, ready to be ticked off. */
export function WorkoutMode({ plan, sets, muscleOf, renderSet, isCardio, onLogCardio, onLog, onPlanChange, onAddBelow, onRemove }: WorkoutModeProps) {
  const [edits, setEdits] = useState<Record<string, RowValues>>({})
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [invalidKey, setInvalidKey] = useState<string | null>(null)
  const [pending, setPending] = useState<Set<string>>(new Set())
  // State updates land after the next render; the ref stops a fast double tap from saving the set twice
  const pendingRef = useRef(new Set<string>())

  const cards = buildCards(plan, sets, edits)
  const items = cards.map((card) => card.item)
  const sortable = useSortable(
    items.map((item) => item.exerciseId),
    (from, to) => onPlanChange(moveTo(items, from, to)),
  )

  const edit = (card: WorkoutCard, row: PlannedRow, patch: Partial<RowValues>) => {
    setEdits((current) => cascadeEdit(current, card.rows, row.setIndex, patch))
    if (row.key === invalidKey) setInvalidKey(null)
  }

  const tick = async (card: WorkoutCard, row: PlannedRow) => {
    if (pendingRef.current.has(row.key)) return
    const { input } = validateSet({ exerciseId: card.item.exerciseId, weight: row.weight, reps: row.reps, rpe: '' })
    if (!input) {
      // Nothing sensible to log yet (a first-time lift has no weight): open the steppers instead
      setOpenKey(row.key)
      setInvalidKey(row.key)
      return
    }
    pendingRef.current.add(row.key)
    setPending(new Set(pendingRef.current))
    try {
      await onLog(input)
      setOpenKey((key) => (key === row.key ? null : key))
    } finally {
      pendingRef.current.delete(row.key)
      setPending(new Set(pendingRef.current))
    }
  }

  return (
    <div className={sortable.dragging === null ? 'set-groups' : 'set-groups sorting'}>
      {cards.map((card) => {
        const { item, logged, rows } = card
        const cardio = isCardio(item.exerciseId)
        const muscle = muscleOf(item.exerciseId)
        // One run is a whole cardio exercise, however many "sets" the plan lists
        const done = cardio ? logged.length > 0 : rows.length === 0
        const lifted = sortable.dragging === item.exerciseId
        return (
          <section
            key={item.exerciseId}
            {...sortable.itemProps(item.exerciseId)}
            className={['exercise-group plan-card', done && 'done', lifted && 'lifted'].filter(Boolean).join(' ')}
            data-muscle={muscle ?? undefined}
            data-testid={`plan-card-${item.exerciseId}`}
          >
            <div className="exercise-rail" aria-hidden />
            <div className="plan-card-head">
              <DragHandle name={item.name} {...sortable.handleProps(item.exerciseId)} />
              <h3 className="plan-card-title">
                {item.name}
                {muscle && <span className="muscle-tag">{t.muscleGroups[muscle] ?? muscle}</span>}
              </h3>
              <Menu
                small
                label={t.exerciseMenu(item.name)}
                items={[
                  { label: t.addExerciseBelow, onSelect: () => onAddBelow(item.exerciseId) },
                  { label: t.removeFromWorkout, danger: true, onSelect: () => onRemove(card) },
                ]}
              />
            </div>
            <div className="exercise-group-body">
              <div className="plan-meta">
                <span className={done ? 'plan-progress done' : 'plan-progress'}>{done ? `✓ ${t.exerciseDone}` : cardio ? t.cardio : t.setsLeft(rows.length)}</span>
                {!cardio && item.lastSets.length > 0 && <span className="muted num">{t.lastTime(lastSetsText(item))}</span>}
              </div>
              {logged.map((set, i) => renderSet(set, i, item.name))}
              {cardio ? (
                <button type="button" className="btn btn-tonal btn-block cardio-log-btn" onClick={() => onLogCardio(item.exerciseId)}>
                  + {t.logCardio}
                </button>
              ) : (
                <>
                  {rows.map((row) => (
                    <PlannedSetRow
                      key={row.key}
                      row={row}
                      bodyweight={item.bodyweight}
                      open={openKey === row.key}
                      invalid={invalidKey === row.key}
                      pending={pending.has(row.key)}
                      onToggle={() => setOpenKey((key) => (key === row.key ? null : row.key))}
                      onChange={(patch) => edit(card, row, patch)}
                      onTick={() => tick(card, row)}
                    />
                  ))}
                  <div className="set-count-actions">
                    {rows.length > 0 && (
                      <button type="button" className="set-count-btn" onClick={() => onPlanChange(withRowCount(cards, item.exerciseId, -1))} aria-label={`${t.fewerSets}: ${item.name}`}>
                        − {t.setWord}
                      </button>
                    )}
                    <button type="button" className="set-count-btn add" onClick={() => onPlanChange(withRowCount(cards, item.exerciseId, 1))} aria-label={`${t.moreSets}: ${item.name}`}>
                      + {t.setWord}
                    </button>
                  </div>
                </>
              )}
            </div>
          </section>
        )
      })}
    </div>
  )
}

interface PlannedSetRowProps {
  row: PlannedRow
  bodyweight: boolean
  open: boolean
  invalid: boolean
  pending: boolean
  onToggle: () => void
  onChange: (patch: Partial<RowValues>) => void
  onTick: () => void
}

function PlannedSetRow({ row, bodyweight, open, invalid, pending, onToggle, onChange, onTick }: PlannedSetRowProps) {
  const number = row.setIndex + 1
  const weightText = row.weight === '' ? t.emptyWeight : bodyweight ? formatLoad(Number(row.weight), true) : t.kg(formatKg(Number(row.weight)))
  const step = formatKg(WEIGHT_STEP_KG)
  const errors = invalid ? validateSet({ exerciseId: 0, weight: row.weight, reps: row.reps, rpe: '' }).errors : null
  const error = errors?.has('weight') ? (row.weight === '' ? t.enterWeightFirst : t.errorWeight) : errors?.has('reps') ? t.errorReps : null
  return (
    <div className={open ? 'planned-row open' : 'planned-row'} data-testid={`planned-row-${row.key}`}>
      <div className="planned-row-main">
        <span className="set-number num planned">#{number}</span>
        <button
          type="button"
          className={`planned-value num${bodyweight ? ' bodyweight' : ''}${row.weight === '' ? ' empty' : ''}`}
          onClick={onToggle}
          aria-expanded={open}
          aria-label={`${bodyweight ? t.addedWeightKg : t.weightKg}: ${weightText}`}
        >
          {weightText}
        </button>
        <button type="button" className="planned-value reps num" onClick={onToggle} aria-expanded={open} aria-label={`${t.reps}: ${row.reps}`}>
          × {row.reps || '–'}
        </button>
        <button type="button" className="tick-btn" onClick={onTick} disabled={pending} aria-label={t.logPlannedSet(number)}>
          {pending ? <span className="spinner small" /> : '✓'}
        </button>
      </div>
      {open && (
        <div className="planned-steppers">
          <div className="field">
            <span className="field-label">{bodyweight ? t.addedWeightKg : t.weightKg}</span>
            <Stepper
              label={bodyweight ? t.addedWeightKg : t.weightKg}
              value={row.weight}
              invalid={errors?.has('weight')}
              onMinus={() => onChange({ weight: stepWeight(row.weight, -WEIGHT_STEP_KG) })}
              onPlus={() => onChange({ weight: stepWeight(row.weight, WEIGHT_STEP_KG) })}
              minusLabel={t.lighter(step)}
              plusLabel={t.heavier(step)}
              minusDisabled={row.weight === '' || Number(row.weight) <= 0}
              onType={{ text: row.weight, inputMode: 'decimal', onChange: (text) => onChange({ weight: sanitizeDecimal(text) }) }}
            />
          </div>
          <div className="field">
            <span className="field-label">{t.reps}</span>
            <Stepper
              label={t.reps}
              value={row.reps}
              invalid={errors?.has('reps')}
              onMinus={() => onChange({ reps: stepReps(row.reps, -1) })}
              onPlus={() => onChange({ reps: stepReps(row.reps, 1) })}
              minusLabel={t.fewerReps}
              plusLabel={t.moreReps}
              minusDisabled={Number(row.reps) <= 1}
              onType={{ text: row.reps, inputMode: 'numeric', onChange: (text) => onChange({ reps: text.replace(/\D/g, '').slice(0, 4) }) }}
            />
          </div>
          {error && <span className="field-error planned-error">{error}</span>}
        </div>
      )}
    </div>
  )
}
