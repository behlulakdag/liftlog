import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Exercise, PlanItem, SetInput, WorkoutSet } from '../../api/types'
import { useRestClock, useRestTimer } from '../../components/contexts'
import { keepsKeyboard } from '../../components/keyboard'
import { useWakeLock } from '../../components/useWakeLock'
import { formatDuration, isCardioExercise } from '../../lib/cardio'
import { unlockAudio } from '../../lib/feedback'
import { formatKg, formatLoad } from '../../lib/format'
import { t } from '../../lib/i18n'
import { gearOf, nextWeight, saveGear, type Gear } from '../../lib/plates'
import { buildCards, cascadeEdit, withRowCount, type RowValues, type WorkoutCard } from '../../lib/routineLogic'
import { sanitizeDecimal } from '../../lib/validation'
import { formatClock } from '../../lib/workoutLogic'
import { BigNumber } from './BigNumber'
import { CardioPanel } from './CardioPanel'
import { ExerciseListSheet } from './ExerciseListSheet'
import { GearSheet } from './GearSheet'
import { loadText } from './loadText'
import { Stage } from './Stage'

const REST_STEP_SECONDS = 15
/** How long "Undo" stays once nobody is resting */
const UNDO_MS = 6000
/** A corrected weight is saved once − and + have been quiet this long */
const SETTLE_MS = 700
const MOST_REPS = 999

export interface SetScreenProps {
  plan: PlanItem[]
  /** The workout's visible sets; what is still to do is the plan minus these */
  sets: WorkoutSet[]
  /** From the catalog; undefined until it has loaded */
  exerciseOf: (exerciseId: number) => Exercise | undefined
  /** Opens on this exercise instead of the first unfinished one */
  startAt: number | null
  /** Saves one set and resolves once the workout was refetched; null when it failed */
  onLog: (input: SetInput, workoutDone: boolean) => Promise<WorkoutSet | null>
  onCorrect: (set: WorkoutSet, values: { weightKg: number; reps: number }) => Promise<void>
  onUndo: (set: WorkoutSet) => Promise<void>
  onEditSet: (set: WorkoutSet) => void
  /** Another order or another number of sets; affects this workout only, never the routine */
  onPlanChange: (items: PlanItem[]) => void
  onAdd: (belowId: number | null) => void
  onRemove: (card: WorkoutCard) => void
  onFinish: () => void
  onBack: () => void
}

/** setId: a written set being corrected; null: the next set to do */
interface Focus {
  exerciseId: number
  setId: number | null
}

/**
 * One thing at a time: while lifting the weight, the reps and a save button; while resting only the clock and what
 * comes next. Both together put some twenty numbers on one screen.
 */
export function SetScreen({ plan, sets, exerciseOf, startAt, onLog, onCorrect, onUndo, onEditSet, onPlanChange, onAdd, onRemove, onFinish, onBack }: SetScreenProps) {
  const [edits, setEdits] = useState<Record<string, RowValues>>({})
  const [focus, setFocus] = useState<Focus | null>(startAt === null ? null : { exerciseId: startAt, setId: null })
  const [saving, setSaving] = useState(false)
  // State lands after the next render; the ref stops a fast double tap from writing the set twice
  const busy = useRef(false)
  const [undo, setUndo] = useState<WorkoutSet | null>(null)
  const [needsWeight, setNeedsWeight] = useState(false)
  const typeWeight = useRef<HTMLButtonElement>(null)
  const typeReps = useRef<HTMLButtonElement>(null)
  /** Reps tapped but not saved yet, for one set only */
  const [pickedReps, setPickedReps] = useState<{ setKey: string; reps: number } | null>(null)
  const [typing, setTyping] = useState<'weight' | 'reps' | 'cardio' | false>(false)
  const [sheet, setSheet] = useState<'list' | 'gear' | null>(null)
  const [gearChoice, setGearChoice] = useState<Record<number, Gear>>({})
  const rest = useRestClock()
  const restTimer = useRestTimer()
  const correction = useCorrection(onCorrect)
  useWakeLock()

  const resting = rest.secondsLeft !== null
  useEffect(() => {
    // The rest screen has room for it, so there it stays for the whole rest
    if (!undo || resting) return
    const timer = setTimeout(() => setUndo(null), UNDO_MS)
    return () => clearTimeout(timer)
  }, [undo, resting])

  const cards = buildCards(plan, sets, edits)
  const isCardio = (exerciseId: number) => {
    const exercise = exerciseOf(exerciseId)
    return exercise ? isCardioExercise(exercise) : false
  }
  // One run is a whole cardio exercise, however many "sets" the plan lists
  const isOpen = (card: WorkoutCard) => (isCardio(card.item.exerciseId) ? card.logged.length === 0 : card.rows.length > 0)
  const card = cards.find((c) => c.item.exerciseId === focus?.exerciseId) ?? cards.find(isOpen) ?? cards[0]
  if (!card) return null

  const { item, logged, rows } = card
  const cardio = isCardio(item.exerciseId)
  const row = rows[0]
  // With every set written, the last one is on the strip
  const written = logged.find((set) => set.id === focus?.setId) ?? (row ? undefined : logged.at(-1))
  const setIndex = written ? logged.indexOf(written) : logged.length
  const known = exerciseOf(item.exerciseId)
  const exercise = known ?? { id: item.exerciseId, name: item.name, bodyweight: item.bodyweight }
  const gear = gearChoice[item.exerciseId] ?? gearOf(exercise)
  const weight = written ? (correction.weightOf(written) ?? String(written.weightKg)) : (row?.weight ?? '')
  const kg = weight === '' ? null : Number(weight)
  const expectedReps = written ? (item.lastSets[setIndex]?.reps ?? null) : Number(row?.reps) || null
  const setKey = `${item.exerciseId}:${written?.id ?? `open${setIndex}`}`
  const reps = pickedReps?.setKey === setKey ? pickedReps.reps : (written?.reps ?? expectedReps)
  const following = nextOpen(cards, card, isOpen)

  const goTo = (exerciseId: number, setId: number | null = null) => {
    correction.flush()
    setNeedsWeight(false)
    setFocus({ exerciseId, setId })
  }

  const changeWeight = (next: string) => {
    if (next === '') return
    setNeedsWeight(false)
    if (written) correction.change(written, next)
    else if (row) setEdits((current) => cascadeEdit(current, rows, row.setIndex, { weight: next }))
  }

  /** Runs one save at a time; everything that writes goes through here. */
  const exclusively = async (work: () => Promise<void>) => {
    if (busy.current) return
    busy.current = true
    setSaving(true)
    try {
      await work()
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  const log = (input: SetInput, lastOfExercise: boolean) =>
    exclusively(async () => {
      const workoutDone = lastOfExercise && !following
      const saved = await onLog(input, workoutDone)
      if (!saved) return
      if (workoutDone) return onFinish()
      setUndo(saved)
      goTo(lastOfExercise ? following!.item.exerciseId : item.exerciseId)
    })

  const saveSet = () => {
    // Pressing the number inside the tap, or iOS would not open the keyboard
    if (reps === null) return typeReps.current?.click()
    if (kg === null) {
      setNeedsWeight(true)
      typeWeight.current?.click()
      return
    }
    if (!written) return void log({ exerciseId: item.exerciseId, reps, weightKg: kg, rpe: null }, rows.length === 1)
    void exclusively(async () => {
      correction.forget()
      await onCorrect(written, { weightKg: kg, reps })
      // Back to where the workout was; with nothing left to do the corrected set stays in view
      if (rows.length > 0) goTo(item.exerciseId)
    })
  }

  const takeBack = () => {
    if (!undo) return
    const set = undo
    setUndo(null)
    restTimer.stop()
    void exclusively(async () => {
      await onUndo(set)
      goTo(set.exerciseId)
    })
  }

  const leave = (then: () => void) => () => {
    correction.flush()
    then()
  }

  const changeReps = (next: number) => setPickedReps({ setKey, reps: Math.min(MOST_REPS, Math.max(1, next)) })
  const lastSet = item.lastSets[setIndex]
  const setLine = (weightKg: number, count: number) => `${formatLoad(weightKg, item.bodyweight)} × ${count}`
  const restView = resting && !written && !typing

  return (
    <section className={typing ? 'set-screen typing' : 'set-screen'} data-testid="set-screen">
      <header className="set-screen-bar">
        <button type="button" className="set-screen-back" onClick={leave(onBack)} aria-label={t.back}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M19 12H5M11 6l-6 6 6 6" />
          </svg>
        </button>
        {typing ? (
          // Keeps the focus until the click itself: closing on press would put "Finish" under the finger
          <button key="typed" type="button" className="quiet-btn" {...keepsKeyboard} onClick={() => (document.activeElement as HTMLElement | null)?.blur()}>
            {t.recapDone}
          </button>
        ) : (
          <div key="finish" className="set-screen-actions">
            {!restView && !cardio && (
              <button
                type="button"
                className="rest-start"
                onClick={() => {
                  unlockAudio() // inside a tap, so iOS allows the beep at the end
                  restTimer.start()
                }}
                data-testid="start-rest"
              >
                <StopwatchIcon /> {t.restTimer}
              </button>
            )}
            <button type="button" className="quiet-btn" onClick={leave(onFinish)} data-testid="finish-workout">
              {t.finishShort}
            </button>
          </div>
        )}
      </header>
      <h1 className="set-screen-title" data-length={item.name.length > 26 ? 'long' : item.name.length > 18 ? 'medium' : 'short'}>
        <button type="button" onClick={() => setSheet('list')} disabled={typing !== false} aria-label={item.name} data-testid="switch-exercise">
          {item.name}
          <Chevron />
        </button>
      </h1>

      {restView ? (
        <RestView
          seconds={rest.secondsLeft!}
          next={cardio ? null : `${t.setNumber(setIndex + 1)}${kg !== null && reps !== null ? ` · ${setLine(kg, reps)}` : ''}`}
          saved={undo && (undo.durationSec != null ? formatDuration(undo.durationSec) : `${formatLoad(undo.weightKg, undo.bodyweight)} × ${undo.reps}`)}
          disabled={saving}
          onAdjust={rest.adjust}
          onUndo={takeBack}
          onSkip={restTimer.stop}
        />
      ) : cardio ? (
        <CardioPanel
          key={item.exerciseId}
          exerciseId={item.exerciseId}
          logged={logged}
          disabled={saving}
          typing={typing !== false}
          onTypingChange={(on) => setTyping(on && 'cardio')}
          onLog={(input) => void log(input, true)}
          onEditSet={onEditSet}
        />
      ) : (
        <>
          <p className="set-line">
            <strong>{written ? t.fixQuestion(setIndex + 1) : t.setNumber(setIndex + 1)}</strong>
            {written ? (
              <button type="button" className="quiet-btn" onClick={leave(() => onEditSet(written))} data-testid="edit-set">
                {t.editDetails}
              </button>
            ) : rest.justEnded ? (
              <span role="status">{t.restDone}</span>
            ) : (
              lastSet && <span className="muted">{t.lastTimeSet(setLine(lastSet.weightKg, lastSet.reps))}</span>
            )}
          </p>
          {!typing && (
            <div className="stage">
              <Stage kg={kg} gear={gear} exercise={exercise} />
            </div>
          )}

          <div className={typing === 'reps' ? 'amount hidden' : 'amount'}>
            <BigNumber
              key={item.exerciseId}
              value={weight}
              text={kg === null ? t.weightPrompt : item.bodyweight ? (kg === 0 ? t.bodyWord : `+${formatKg(kg)}`) : formatKg(kg)}
              unit={kg === null || (item.bodyweight && !kg) ? undefined : 'kg'}
              label={item.bodyweight ? t.addedWeightKg : t.weightKg}
              typeLabel={t.typeWeight(kg === null ? t.emptyWeight : t.kg(formatKg(kg)))}
              minusLabel={t.lighter(formatKg(gear.stepKg))}
              plusLabel={t.heavier(formatKg(gear.stepKg))}
              minusDisabled={!kg}
              onMinus={() => changeWeight(nextWeight(weight, -1, gear))}
              onPlus={() => changeWeight(nextWeight(weight, 1, gear))}
              onType={(text) => changeWeight(sanitizeDecimal(text))}
              onTypingChange={(on) => setTyping(on && 'weight')}
              error={needsWeight ? t.enterWeightFirst : null}
              typeButton={typeWeight}
            />
            {gear.kind === 'body' ? (
              <p className="load-text">{loadText(kg, gear, item.name)}</p>
            ) : (
              <button type="button" className="load-text" onClick={() => setSheet('gear')} disabled={!known}>
                {known && loadText(kg, gear, item.name)}
                {known && <Chevron />}
              </button>
            )}
          </div>
          <div className={typing === 'weight' ? 'amount hidden' : 'amount second-number'}>
            <BigNumber
              key={setKey}
              value={reps === null ? '' : String(reps)}
              text={reps === null ? '–' : String(reps)}
              unit={t.repsUnit}
              label={t.reps}
              typeLabel={t.typeReps(reps)}
              minusLabel={t.fewerReps}
              plusLabel={t.moreReps}
              minusDisabled={reps === null || reps <= 1}
              onMinus={() => changeReps((reps ?? 1) - 1)}
              onPlus={() => changeReps((reps ?? 0) + 1)}
              onType={(text) => changeReps(Number(text))}
              clean={(text) => text.replace(/\D/g, '').slice(0, 3)}
              onTypingChange={(on) => setTyping(on && 'reps')}
              typeButton={typeReps}
            />
          </div>

          {!typing && (
            <>
              <button type="button" className="btn btn-primary btn-block big-btn save-set" onClick={saveSet} disabled={saving} data-testid="save-set">
                {written ? t.saveFix : t.saveSet}
              </button>
              <DoneSets
                item={item}
                logged={logged}
                current={written}
                onPick={(set) => goTo(item.exerciseId, set.id === written?.id && rows.length > 0 ? null : set.id)}
                action={
                  undo && !written ? (
                    <button type="button" className="quiet-btn undo" onClick={takeBack} disabled={saving} data-testid="undo-set">
                      {t.undo}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="quiet-btn"
                      onClick={() => {
                        onPlanChange(withRowCount(cards, item.exerciseId, 1))
                        goTo(item.exerciseId)
                      }}
                      aria-label={`${t.moreSets}: ${item.name}`}
                    >
                      {t.oneMoreSet}
                    </button>
                  )
                }
              />
            </>
          )}
        </>
      )}

      {!typing && !restView && (
        <button type="button" className="next-exercise" onClick={() => setSheet('list')} data-testid="open-list">
          <span className="next-exercise-name">
            {following ? (
              <>
                <span className="muted">{t.nextExercise}</span>
                {following.item.name}
              </>
            ) : (
              t.lastExercise
            )}
          </span>
          <span className="next-exercise-change">{t.changeExercises}</span>
        </button>
      )}

      {sheet === 'list' && (
        <ExerciseListSheet
          cards={cards}
          currentId={item.exerciseId}
          isCardio={isCardio}
          onOpen={(exerciseId) => {
            goTo(exerciseId)
            setSheet(null)
          }}
          onPlanChange={onPlanChange}
          onAdd={(belowId) => {
            setSheet(null)
            onAdd(belowId)
          }}
          onRemove={onRemove}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'gear' && (
        <GearSheet
          gear={gear}
          onChange={(next) => {
            saveGear(item.exerciseId, next)
            setGearChoice((current) => ({ ...current, [item.exerciseId]: next }))
          }}
          onClose={() => setSheet(null)}
        />
      )}
    </section>
  )
}

/** Says "this opens something" next to words that would otherwise look like plain text */
const Chevron = () => (
  <svg className="chevron" width="0.7em" height="0.7em" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M2 4l4 4 4-4" />
  </svg>
)

/** The next exercise with something left to do: after this one first, then whatever was skipped before it. */
function nextOpen(cards: WorkoutCard[], current: WorkoutCard, isOpen: (card: WorkoutCard) => boolean): WorkoutCard | undefined {
  const at = cards.indexOf(current)
  return [...cards.slice(at + 1), ...cards.slice(0, at)].find(isOpen)
}

/**
 * Weight of a written set while − and + are still moving: shown at once, saved when they rest, so holding the
 * button does not send forty requests. Leaving the set saves what is waiting.
 */
function useCorrection(save: SetScreenProps['onCorrect']) {
  const [draft, setDraft] = useState<{ set: WorkoutSet; weight: string } | null>(null)
  const waiting = useRef<{ set: WorkoutSet; weight: string; timer: ReturnType<typeof setTimeout> } | null>(null)
  const latestSave = useRef(save)
  useEffect(() => {
    latestSave.current = save
  })

  const flush = () => {
    const pending = waiting.current
    if (!pending) return
    clearTimeout(pending.timer)
    waiting.current = null
    void latestSave.current(pending.set, { weightKg: Number(pending.weight), reps: pending.set.reps }).finally(() => setDraft((d) => (d === null || d.set.id === pending.set.id ? null : d)))
  }
  const flushLatest = useRef(flush)
  useEffect(() => {
    flushLatest.current = flush
  })
  useEffect(() => () => flushLatest.current(), [])

  return {
    weightOf: (set: WorkoutSet) => (draft?.set.id === set.id ? draft.weight : null),
    change: (set: WorkoutSet, weight: string) => {
      if (waiting.current) clearTimeout(waiting.current.timer)
      waiting.current = { set, weight, timer: setTimeout(() => flushLatest.current(), SETTLE_MS) }
      setDraft({ set, weight })
    },
    flush,
    /** The weight goes out with the new reps instead */
    forget: () => {
      if (waiting.current) clearTimeout(waiting.current.timer)
      waiting.current = null
      setDraft(null)
    },
  }
}

interface RestViewProps {
  seconds: number
  /** The set after the rest, so the plates can be changed meanwhile; null for a run or a ride */
  next: string | null
  /** The set just written, while it can still be taken back */
  saved: string | null
  disabled: boolean
  onAdjust: (delta: number) => void
  onUndo: () => void
  onSkip: () => void
}

/** Readable from the bench: the clock, what was saved, what is next. */
function RestView({ seconds, next, saved, disabled, onAdjust, onUndo, onSkip }: RestViewProps) {
  return (
    <div className="rest-view" data-testid="rest-stage">
      <p className="rest-saved" role="status">
        {saved && (
          <>
            <span>{t.setSaved(saved)}</span>
            <button type="button" className="quiet-btn undo" onClick={onUndo} disabled={disabled} data-testid="undo-set">
              {t.undo}
            </button>
          </>
        )}
      </p>
      <div className="rest-stage">
        <span className="rest-stage-clock" role="timer" aria-label={`${t.resting}: ${formatClock(seconds)}`}>
          {formatClock(seconds)}
        </span>
        <div className="rest-stage-actions">
          <button type="button" onClick={() => onAdjust(-REST_STEP_SECONDS)} aria-label={t.restLess}>
            {t.shorter}
          </button>
          <button type="button" onClick={() => onAdjust(REST_STEP_SECONDS)} aria-label={t.restMore}>
            {t.longer}
          </button>
        </div>
      </div>
      {next && (
        <p className="rest-next">
          <span className="muted">{t.nextExercise}</span>
          {next}
        </p>
      )}
      <button type="button" className="btn btn-primary btn-block big-btn save-set" onClick={onSkip} data-testid="skip-rest">
        {t.restSkip}
      </button>
    </div>
  )
}

const StopwatchIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
    <circle cx="12" cy="14" r="8" />
    <path d="M12 14V9.5M9.5 2.5h5" />
  </svg>
)

interface DoneSetsProps {
  item: PlanItem
  logged: WorkoutSet[]
  /** The one being corrected */
  current: WorkoutSet | undefined
  onPick: (set: WorkoutSet) => void
  action: ReactNode
}

/** Only what is done; a tap opens it for a fix. Sets still to do are not drawn, the line at the top says which one is up. */
function DoneSets({ item, logged, current, onPick, action }: DoneSetsProps) {
  return (
    <div className="done-sets">
      <div className="done-sets-list">
        {logged.map((set, i) => (
          <button
            type="button"
            key={set.id}
            {...keepsKeyboard}
            className={set.id === current?.id ? 'done-set current' : 'done-set'}
            onClick={() => onPick(set)}
            aria-label={t.setSlotDone(i + 1, formatLoad(set.weightKg, item.bodyweight), set.reps)}
            aria-current={set.id === current?.id || undefined}
            data-testid="saved-set"
          >
            {formatLoad(set.weightKg, item.bodyweight)} × {set.reps}
          </button>
        ))}
      </div>
      {action}
    </div>
  )
}
