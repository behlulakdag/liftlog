import { useRef, useState, type ReactNode } from 'react'
import type { PlanItem, SetInput, WorkoutSet } from '../api/types'
import { DragHandle } from '../components/DragHandle'
import { Menu } from '../components/Menu'
import { Stepper } from '../components/Stepper'
import { useSortable } from '../components/useSortable'
import { useWakeLock } from '../components/useWakeLock'
import { formatKg, formatLoad } from '../lib/format'
import { t } from '../lib/i18n'
import { nextWeight, type Gear } from '../lib/plates'
import { buildCards, cascadeEdit, lastSetsText, moveTo, stepReps, withRowCount, type PlannedRow, type RowValues, type WorkoutCard } from '../lib/routineLogic'
import { sanitizeDecimal, validateSet } from '../lib/validation'

interface WorkoutModeProps {
  plan: PlanItem[]
  /** The workout's visible sets; open rows are the plan minus these */
  sets: WorkoutSet[]
  muscleOf: (exerciseId: number) => string | null
  /** What it is done with decides how far − and + go: a dumbbell and a machine step differently */
  gearFor: (item: PlanItem) => Gear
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
export function WorkoutMode({ plan, sets, muscleOf, renderSet, isCardio, onLogCardio, onLog, onPlanChange, onAddBelow, onRemove, gearFor }: WorkoutModeProps) {
  const [edits, setEdits] = useState<Record<string, RowValues>>({})
  const [openKey, setOpenKey] = useState<string | null>(null)
  /** The number that was tapped, which is the one to type */
  const [typing, setTyping] = useState<keyof RowValues>('weight')
  useWakeLock()
  const [invalidKey, setInvalidKey] = useState<string | null>(null)
  const [pending, setPending] = useState<Set<string>>(new Set())
  // State updates land after the next render; the ref stops a fast double tap from saving the set twice
  const pendingRef = useRef(new Set<string>())

  const cards = buildCards(plan, sets, edits)
  const items = cards.map((card) => card.item)
  // Only the set that is up next gets the filled ✓; a column of filled ones would shout from every row.
  // It stays on the exercise being done, which need not be the first one of the list.
  const isOpen = (card: WorkoutCard) => !isCardio(card.item.exerciseId) && card.rows.length > 0
  const nextCard = cards.find((card) => card.item.exerciseId === sets.at(-1)?.exerciseId && isOpen(card)) ?? cards.find(isOpen)
  const nextKey = nextCard?.rows[0].key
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
      setTyping(row.weight === '' || row.reps !== '' ? 'weight' : 'reps')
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
                      next={row.key === nextKey}
                      gear={gearFor(item)}
                      bodyweight={item.bodyweight}
                      open={openKey === row.key}
                      invalid={invalidKey === row.key}
                      pending={pending.has(row.key)}
                      typing={typing}
                      onOpen={(value) => {
                        setTyping(value)
                        setOpenKey((key) => (key === row.key && typing === value ? null : row.key))
                      }}
                      onChange={(patch) => edit(card, row, patch)}
                      onTick={() => tick(card, row)}
                    />
                  ))}
                  <div className="set-count-actions">
                    {rows.length > 0 && (
                      <button type="button" className="set-count-btn" onClick={() => onPlanChange(withRowCount(cards, item.exerciseId, -1))} aria-label={`${t.fewerSets}: ${item.name}`}>
                        {t.oneFewerSet}
                      </button>
                    )}
                    <button type="button" className="set-count-btn add" onClick={() => onPlanChange(withRowCount(cards, item.exerciseId, 1))} aria-label={`${t.moreSets}: ${item.name}`}>
                      {t.oneMoreSet}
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
  next: boolean
  gear: Gear
  bodyweight: boolean
  open: boolean
  invalid: boolean
  pending: boolean
  typing: keyof RowValues
  onOpen: (value: keyof RowValues) => void
  onChange: (patch: Partial<RowValues>) => void
  onTick: () => void
}

function PlannedSetRow({ row, next, gear, bodyweight, open, invalid, pending, typing, onOpen, onChange, onTick }: PlannedSetRowProps) {
  const number = row.setIndex + 1
  const weightText = row.weight === '' ? t.weightPrompt : bodyweight ? formatLoad(Number(row.weight), true) : t.kg(formatKg(Number(row.weight)))
  const step = formatKg(gear.stepKg)
  const errors = invalid ? validateSet({ exerciseId: 0, weight: row.weight, reps: row.reps, rpe: '' }).errors : null
  const error = errors?.has('weight') ? (row.weight === '' ? t.enterWeightFirst : t.errorWeight) : errors?.has('reps') ? t.errorReps : null
  return (
    <div className={['planned-row', open && 'open', next && 'next'].filter(Boolean).join(' ')} data-testid={`planned-row-${row.key}`}>
      <div className="planned-row-main">
        <span className="set-number num planned">{number}</span>
        <button
          type="button"
          className={`planned-value num${bodyweight ? ' bodyweight' : ''}${row.weight === '' ? ' empty' : ''}`}
          onClick={() => onOpen('weight')}
          aria-expanded={open}
          aria-label={`${bodyweight ? t.addedWeightKg : t.weightKg}: ${weightText}`}
        >
          {weightText}
        </button>
        <button type="button" className="planned-value reps num" onClick={() => onOpen('reps')} aria-expanded={open} aria-label={`${t.reps}: ${row.reps}`}>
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
              onMinus={() => onChange({ weight: nextWeight(row.weight, -1, gear) })}
              onPlus={() => onChange({ weight: nextWeight(row.weight, 1, gear) })}
              minusLabel={t.lighter(step)}
              plusLabel={t.heavier(step)}
              minusDisabled={row.weight === '' || Number(row.weight) <= 0}
              typing={typing === 'weight'}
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
              typing={typing === 'reps'}
              onType={{ text: row.reps, inputMode: 'numeric', onChange: (text) => onChange({ reps: text.replace(/\D/g, '').slice(0, 4) }) }}
            />
          </div>
          {error && <span className="field-error planned-error">{error}</span>}
        </div>
      )}
    </div>
  )
}
