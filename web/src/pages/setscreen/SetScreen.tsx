import { useEffect, useRef, useState } from 'react'
import type { Exercise, PlanItem, SetInput, WorkoutSet } from '../../api/types'
import { useRestClock, useRestTimer } from '../../components/contexts'
import { keepsKeyboard } from '../../components/keyboard'
import { useWakeLock } from '../../components/useWakeLock'
import { formatDuration, isCardioExercise } from '../../lib/cardio'
import { unlockAudio } from '../../lib/feedback'
import { formatKg, formatLoad, formatShortDate } from '../../lib/format'
import { t } from '../../lib/i18n'
import { gearOf, nextWeight, saveGear, type Gear } from '../../lib/plates'
import { buildCards, cascadeEdit, withRowCount, type RowValues, type WorkoutCard } from '../../lib/routineLogic'
import { sanitizeDecimal } from '../../lib/validation'
import { formatClock } from '../../lib/workoutLogic'
import { BigNumber } from './BigNumber'
import { CardioPanel } from './CardioPanel'
import { ExerciseListSheet } from './ExerciseListSheet'
import { GearSheet } from './GearSheet'
import { RepsStrip } from './RepsStrip'
import { loadText } from './loadText'
import { Stage } from './Stage'

const REST_STEP_SECONDS = 15
/** How long "8 logged, Undo" stays */
const UNDO_MS = 6000
/** Changing the weight during a rest shows the plates for a moment instead of the countdown */
const PEEK_MS = 2500
/** A corrected weight is saved once − and + have been quiet this long */
const SETTLE_MS = 700
const FEWEST_COLUMNS = 4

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

/** One exercise and one set at a time: weight, reps, and a button that says what it will save. */
export function SetScreen({ plan, sets, exerciseOf, startAt, onLog, onCorrect, onUndo, onEditSet, onPlanChange, onAdd, onRemove, onFinish, onBack }: SetScreenProps) {
  const [edits, setEdits] = useState<Record<string, RowValues>>({})
  const [focus, setFocus] = useState<Focus | null>(startAt === null ? null : { exerciseId: startAt, setId: null })
  const [saving, setSaving] = useState(false)
  // State lands after the next render; the ref stops a fast double tap from writing the set twice
  const busy = useRef(false)
  const [undo, setUndo] = useState<{ set: WorkoutSet; text: string } | null>(null)
  const [needsWeight, setNeedsWeight] = useState(false)
  const typeButton = useRef<HTMLButtonElement>(null)
  /** Reps tapped but not saved yet, for one set only */
  const [pickedReps, setPickedReps] = useState<{ setKey: string; reps: number } | null>(null)
  const [typing, setTyping] = useState(false)
  const [peeking, setPeeking] = useState(false)
  const [sheet, setSheet] = useState<'list' | 'gear' | null>(null)
  const [gearChoice, setGearChoice] = useState<Record<number, Gear>>({})
  const rest = useRestClock()
  const restTimer = useRestTimer()
  const correction = useCorrection(onCorrect)
  useWakeLock()

  useEffect(() => {
    if (!undo) return
    const timer = setTimeout(() => setUndo(null), UNDO_MS)
    return () => clearTimeout(timer)
  }, [undo])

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
  const resting = rest.secondsLeft !== null

  const goTo = (exerciseId: number, setId: number | null = null) => {
    correction.flush()
    setNeedsWeight(false)
    setFocus({ exerciseId, setId })
  }

  const changeWeight = (next: string) => {
    if (next === '') return
    setNeedsWeight(false)
    if (resting) setPeeking(true)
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

  const log = (input: SetInput, text: string, lastOfExercise: boolean) =>
    exclusively(async () => {
      const workoutDone = lastOfExercise && !following
      const saved = await onLog(input, workoutDone)
      if (!saved) return
      setPeeking(false)
      if (workoutDone) return onFinish()
      setUndo({ set: saved, text })
      goTo(lastOfExercise ? following!.item.exerciseId : item.exerciseId)
    })

  const saveSet = () => {
    if (reps === null) return
    if (kg === null) {
      setNeedsWeight(true)
      // Inside the tap, or iOS would not open the keyboard
      typeButton.current?.click()
      return
    }
    if (!written) return void log({ exerciseId: item.exerciseId, reps, weightKg: kg, rpe: null }, String(reps), rows.length === 1)
    void exclusively(async () => {
      correction.forget()
      await onCorrect(written, { weightKg: kg, reps })
      // Back to where the workout was; with nothing left to do the corrected set stays in view
      if (rows.length > 0) goTo(item.exerciseId)
    })
  }

  const takeBack = () => {
    if (!undo) return
    const { set } = undo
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
          <button key="finish" type="button" className="quiet-btn" onClick={leave(onFinish)} data-testid="finish-workout">
            {t.finishShort}
          </button>
        )}
      </header>
      <h1 className="set-screen-title" data-length={item.name.length > 26 ? 'long' : item.name.length > 18 ? 'medium' : 'short'}>
        <button type="button" onClick={() => setSheet('list')} disabled={typing} aria-label={item.name} data-testid="switch-exercise">
          {item.name}
          <Chevron />
        </button>
      </h1>

      {cardio ? (
        <CardioPanel
          key={item.exerciseId}
          exerciseId={item.exerciseId}
          logged={logged}
          disabled={saving}
          typing={typing}
          onTypingChange={setTyping}
          onLog={(input) => void log(input, formatDuration(input.durationSec ?? 0), true)}
          onEditSet={onEditSet}
        />
      ) : (
        <>
          {!typing && (
            <div className="stage">
              {resting && !peeking ? (
                <RestCountdown seconds={rest.secondsLeft!} onAdjust={rest.adjust} onSkip={restTimer.stop} />
              ) : (
                <Stage kg={kg} gear={gear} exercise={exercise} />
              )}
              {peeking && <PeekTimer key={weight} onDone={() => setPeeking(false)} />}
            </div>
          )}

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
            onTypingChange={setTyping}
            error={needsWeight ? t.enterWeightFirst : null}
            typeButton={typeButton}
          />
          {gear.kind === 'body' ? (
            <p className="load-text">{loadText(kg, gear, item.name)}</p>
          ) : (
            <button type="button" className="load-text" onClick={() => setSheet('gear')} disabled={!known}>
              {known && loadText(kg, gear, item.name)}
              {known && <Chevron />}
            </button>
          )}

          {!typing && (
            <>
              <SetColumns
                card={card}
                current={setIndex}
                onPick={(set) => goTo(item.exerciseId, set?.id ?? null)}
                onAddSet={() => {
                  onPlanChange(withRowCount(cards, item.exerciseId, 1))
                  goTo(item.exerciseId)
                }}
              />
              <div className="set-question">
                <span>{written ? t.fixQuestion(setIndex + 1) : t.repsQuestion(setIndex + 1)}</span>
                {written ? (
                  <button type="button" className="quiet-btn" onClick={leave(() => onEditSet(written))} data-testid="edit-set">
                    {t.editDetails}
                  </button>
                ) : undo ? (
                  <UndoLine text={undo.text} onUndo={takeBack} disabled={saving} />
                ) : resting && peeking ? (
                  <span className="muted num">{formatClock(rest.secondsLeft!)}</span>
                ) : (
                  <RestStart
                    justEnded={rest.justEnded}
                    seconds={rest.length}
                    onStart={() => {
                      unlockAudio() // inside a tap, so iOS allows the beep at the end
                      restTimer.start()
                    }}
                  />
                )}
              </div>
              <RepsStrip
                key={setKey}
                expected={expectedReps}
                chosen={reps}
                disabled={saving}
                onChoose={(next) => setPickedReps({ setKey, reps: next })}
              />
              <button type="button" className="btn btn-primary save-set" onClick={saveSet} disabled={saving || reps === null} data-testid="save-set">
                <span>{written ? t.saveFix : t.saveSet(setIndex + 1)}</span>
                <small className="num">{reps === null ? t.chooseReps : kg === null ? t.enterWeightFirst : `${formatLoad(kg, item.bodyweight)} × ${reps}`}</small>
              </button>
            </>
          )}
        </>
      )}

      {!typing && (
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
            {cardio && undo && <span className="muted"> {t.repsWritten(undo.text)}</span>}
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

/** Invisible: lives as long as the plates are shown during a rest, and starts over with each new weight (its key). */
function PeekTimer({ onDone }: { onDone: () => void }) {
  const done = useRef(onDone)
  useEffect(() => {
    done.current = onDone
  })
  useEffect(() => {
    const timer = setTimeout(() => done.current(), PEEK_MS)
    return () => clearTimeout(timer)
  }, [])
  return null
}

/** Readable from the bench: nothing else is on the stage while resting. */
function RestCountdown({ seconds, onAdjust, onSkip }: { seconds: number; onAdjust: (delta: number) => void; onSkip: () => void }) {
  return (
    <div className="rest-stage" data-testid="rest-stage">
      <span className="rest-stage-clock" role="timer" aria-label={`${t.resting}: ${formatClock(seconds)}`}>
        {formatClock(seconds)}
      </span>
      <div className="rest-stage-actions">
        <button type="button" onClick={() => onAdjust(-REST_STEP_SECONDS)} aria-label={t.restLess}>
          −15
        </button>
        <button type="button" onClick={onSkip} aria-label={t.restSkip}>
          {t.skip}
        </button>
        <button type="button" onClick={() => onAdjust(REST_STEP_SECONDS)} aria-label={t.restMore}>
          +15
        </button>
      </div>
    </div>
  )
}

/** Resting is also possible without saving a set first, and shows beforehand how long it will be. */
function RestStart({ justEnded, seconds, onStart }: { justEnded: boolean; seconds: number; onStart: () => void }) {
  if (justEnded) return <span role="status">{t.restDone}</span>
  return (
    <button type="button" className="rest-start" onClick={onStart} data-testid="start-rest">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
        <circle cx="12" cy="14" r="8" />
        <path d="M12 14V9.5M9.5 2.5h5" />
      </svg>
      {t.restTimer} <span className="num">{formatClock(seconds)}</span>
    </button>
  )
}

function UndoLine({ text, disabled, onUndo }: { text: string; disabled: boolean; onUndo: () => void }) {
  return (
    <span className="undo-line" role="status">
      <span className="muted">{t.repsWritten(text)}</span>
      <button type="button" className="quiet-btn" onClick={onUndo} disabled={disabled} data-testid="undo-set">
        {t.undo}
      </button>
    </span>
  )
}

interface SetColumnsProps {
  card: WorkoutCard
  current: number
  /** undefined: the next set to do */
  onPick: (set: WorkoutSet | undefined) => void
  onAddSet: () => void
}

/** What each set was done with, one card per set; last time's sets stand right above them. */
function SetColumns({ card: { item, logged, rows }, current, onPick, onAddSet }: SetColumnsProps) {
  const total = logged.length + rows.length
  const columns = Math.max(FEWEST_COLUMNS, item.lastSets.length, total + 1)
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // With many sets the current one may sit outside the strip; one earlier card stays in view
    const slots = strip.current?.querySelectorAll<HTMLElement>('.set-slot')
    const before = slots?.[Math.max(0, current - 1)]
    if (strip.current && before) strip.current.scrollLeft = before.offsetLeft - (slots[0]?.offsetLeft ?? 0)
  }, [current])
  return (
    <div className="set-columns" ref={strip} style={{ gridTemplateColumns: `52px repeat(${columns}, minmax(62px, 1fr))` }}>
      {item.lastSets.length > 0 && (
        <>
          <span className="set-columns-label muted">{item.lastDate ? formatShortDate(item.lastDate) : ''}</span>
          {Array.from({ length: columns }, (_, i) => (
            <span key={i} className="last-set muted num">
              {item.lastSets[i] && `${shortLoad(item.lastSets[i].weightKg, item.bodyweight)}×${item.lastSets[i].reps}`}
            </span>
          ))}
        </>
      )}
      <span className="set-columns-label today">{t.todayWord}</span>
      {Array.from({ length: total }, (_, i) => {
        const set = logged[i] as WorkoutSet | undefined
        return (
          <button
            type="button"
            key={i}
            {...keepsKeyboard}
            className={['set-slot', i === current && 'current', set && 'written'].filter(Boolean).join(' ')}
            onClick={() => onPick(set)}
            aria-label={set ? t.setSlotDone(i + 1, formatLoad(set.weightKg, item.bodyweight), set.reps) : t.setSlotOpen(i + 1)}
            aria-current={i === current || undefined}
            data-testid={set ? 'saved-set' : 'open-set'}
          >
            {set ? (
              <>
                <strong>
                  {shortLoad(set.weightKg, item.bodyweight)}
                  {set.weightKg > 0 && <small> kg</small>}
                </strong>
                <span>× {set.reps}</span>
              </>
            ) : (
              <span>{t.setNumber(i + 1)}</span>
            )}
          </button>
        )
      })}
      <button type="button" className="set-slot add" onClick={onAddSet} aria-label={`${t.moreSets}: ${item.name}`}>
        <span>+</span>
      </button>
    </div>
  )
}

/** A weight that fits a card: "80", "+10" on a belt, or the word for no added weight. */
const shortLoad = (weightKg: number, bodyweight: boolean) => (!bodyweight ? formatKg(weightKg) : weightKg === 0 ? t.bodyWord : `+${formatKg(weightKg)}`)
