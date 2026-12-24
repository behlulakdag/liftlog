import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { api } from '../api/endpoints'
import { queryKeys } from '../api/queryKeys'
import type { Exercise, PlanItem, SetInput, WorkoutDetail, WorkoutSet } from '../api/types'
import { Confetti } from '../components/Confetti'
import { useRestTimer } from '../components/contexts'
import { Sheet } from '../components/Sheet'
import { DetailSkeleton } from '../components/Skeletons'
import { ErrorState, MessageState } from '../components/StateViews'
import { useConfirm, useToast } from '../components/contexts'
import { Menu } from '../components/Menu'
import { unlockAudio, vibrate } from '../lib/feedback'
import { errorMessage, formatLoad } from '../lib/format'
import { t } from '../lib/i18n'
import { todayIso } from '../lib/nutrition'
import { isMarkedFinished, markFinished } from '../lib/finishedWorkout'
import { buildCards, plannedSetsFor, ROUTINE_NAME_MAX, routineFromCards, toPlanEntries, type WorkoutCard } from '../lib/routineLogic'
import { visibleVolume, weightAfterPick } from '../lib/workoutLogic'
import { ExercisePicker } from './ExercisePicker'
import { SetEditorSheet, type SetEditorProps } from './SetEditorSheet'
import { WorkoutMode } from './WorkoutMode'
import { SetScreen } from './setscreen/SetScreen'
import { WorkoutOverview } from './setscreen/WorkoutOverview'
import { CheckIcon, DumbbellIcon } from '../components/Icons'
import { SwipeToDelete } from '../components/SwipeToDelete'
import { goBackOrHome } from '../lib/navigation'
import { gearOf } from '../lib/plates'
import { formatDuration, formatKm, isCardioExercise, isCardioSet } from '../lib/cardio'

/** `exercise`: adding starts on it, as if it had been picked (from the muscle map's suggestions) */
type Editor = { mode: 'add'; exercise?: Exercise } | { mode: 'edit'; set: WorkoutSet }

/** Where picked exercises go: under one of the cards, or at the end */
type Adding = { below: number | null }

/** The list of all exercises while training, one exercise alone on the big screen, or the overview at the end */
type View = { name: 'list' } | { name: 'sets'; exerciseId: number } | { name: 'overview' }

export function WorkoutDetailPage() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const toast = useToast()
  /** Takes the "new record" message back when the set behind it is undone */
  const dismissRecord = useRef<ReturnType<typeof toast>>(undefined)
  const confirm = useConfirm()
  const restTimer = useRestTimer()

  const [editor, setEditor] = useState<Editor | null>(null)
  const [saving, setSaving] = useState(false)
  const [editingWorkout, setEditingWorkout] = useState(false)
  const [adding, setAdding] = useState<Adding | null>(null)
  const [savingRoutine, setSavingRoutine] = useState(false)
  const [newSetId, setNewSetId] = useState<number | null>(null)
  const [celebrate, setCelebrate] = useState(false)
  // null until the user chose one: the workout itself decides what to open on
  const [chosenView, setView] = useState<View | null>(null)
  const [pendingDelete, setPendingDelete] = useState<Set<number>>(new Set())

  const query = useQuery({ queryKey: queryKeys.workout(id), queryFn: () => api.workout(id) })
  const profile = useQuery({ queryKey: queryKeys.profile, queryFn: api.profile, staleTime: 5 * 60_000 })
  // Sets do not carry the muscle group; the exercise catalog (shared with the picker) does
  const exercises = useQuery({ queryKey: queryKeys.exercises, queryFn: api.exercises, staleTime: 5 * 60_000 })
  const exerciseOf = (exerciseId: number) => exercises.data?.find((e) => e.id === exerciseId)
  const routineId = query.data?.routineId ?? null
  const plan = useQuery({ queryKey: queryKeys.workoutPlan(id), queryFn: () => api.workoutPlan(id) })
  const routines = useQuery({ queryKey: queryKeys.routines, queryFn: api.routines, enabled: routineId !== null })
  // Gone when the routine was deleted since
  const routine = routines.data?.find((r) => r.id === routineId)

  const refreshAll = async () => {
    await Promise.all([
      // Also refetches the plan, whose key sits under the workout's
      queryClient.invalidateQueries({ queryKey: queryKeys.workout(id) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.workouts }),
      queryClient.invalidateQueries({ queryKey: queryKeys.stats }),
    ])
  }

  /** Order and set counts belong to this workout alone; shown at once, then saved. */
  const changePlan = async (items: PlanItem[]) => {
    const key = queryKeys.workoutPlan(id)
    await queryClient.cancelQueries({ queryKey: key })
    queryClient.setQueryData(key, items)
    try {
      queryClient.setQueryData(key, await api.savePlan(id, toPlanEntries(items)))
    } catch (error) {
      toast({ message: errorMessage(error) })
      await queryClient.invalidateQueries({ queryKey: key })
    }
  }

  const addExercises = async (picked: Exercise[]) => {
    const below = adding?.below ?? null
    setAdding(null)
    setView((view) => (view?.name === 'sets' ? view : { name: 'list' }))
    const items = cards.map((card) => card.item)
    const at = below === null ? items.length : items.findIndex((item) => item.exerciseId === below) + 1
    const added = picked.map(({ id: exerciseId, name, bodyweight }): PlanItem => ({ exerciseId, name, bodyweight, plannedSets: 1, targetReps: null, lastSets: [], lastDate: null }))
    const next = [...items.slice(0, at), ...added, ...items.slice(at)]
    try {
      // The first save brings back what was done last time, which decides how many sets to open
      const known = await api.savePlan(id, toPlanEntries(next))
      const isNew = new Set(picked.map((exercise) => exercise.id))
      await changePlan(known.map((item, i) => (isNew.has(item.exerciseId) ? { ...item, plannedSets: plannedSetsFor(item, items[Math.min(i, at) - 1]) } : item)))
    } catch (error) {
      toast({ message: errorMessage(error) })
    }
  }

  const removeExercise = async (card: WorkoutCard) => {
    const { item, logged } = card
    if (logged.length > 0 && !(await confirm({ title: t.removeFromWorkoutTitle, item: item.name, message: t.removeWithSets(logged.length), confirmLabel: t.remove }))) return
    try {
      for (const set of logged) await api.deleteSet(set.id)
      await changePlan(cards.map((c) => c.item).filter((i) => i.exerciseId !== item.exerciseId))
      if (logged.length > 0) await refreshAll()
    } catch (error) {
      toast({ message: errorMessage(error) })
    }
  }

  const updateRoutine = async () => {
    if (!routine || !(await confirm({ title: t.updateRoutineTitle, item: routine.name, message: t.updateRoutineBody, confirmLabel: t.update }))) return
    try {
      await api.updateRoutine(routine.id, { name: routine.name, exercises: routineFromCards(cards) })
      await queryClient.invalidateQueries({ queryKey: queryKeys.routines })
      toast({ message: t.routineSaved(routine.name) })
    } catch (error) {
      toast({ message: errorMessage(error) })
    }
  }

  const saveSet = async (input: SetInput, count: number) => {
    if (!editor) return
    unlockAudio() // inside a tap, so iOS allows the rest timer's beep later
    setSaving(true)
    try {
      if (editor.mode === 'add') {
        // One request per set, in order, so set numbers and the PR check match adding them by hand.
        // If one fails, the sets already saved stay and the list is refreshed in `finally`.
        const saved: WorkoutSet[] = []
        for (let i = 0; i < count; i++) saved.push(await api.addSet(id, input))
        afterSetsAdded(saved, input.durationSec == null)
      } else {
        await api.updateSet(editor.set.id, input)
      }
      setEditor(null)
    } catch (error) {
      toast({ message: errorMessage(error) })
    } finally {
      await refreshAll()
      setSaving(false)
    }
  }

  /** Starts the rest timer where a rest makes sense and celebrates any personal record. */
  const afterSetsAdded = (saved: WorkoutSet[], restNext: boolean) => {
    if (restNext) restTimer.start()
    const records = saved.filter((s) => s.newPersonalRecord)
    if (records.length > 0) {
      setCelebrate(true)
      vibrate([30, 40, 30, 40, 80])
      setTimeout(() => setCelebrate(false), 1800)
      dismissRecord.current = toast({ message: t.newPr(records[0].exerciseName), durationMs: 4500 })
    } else {
      vibrate(20)
    }
  }

  /** The ✓ of a row in the list, or the save button of the big screen. */
  const logSet = async (input: SetInput, workoutDone: boolean): Promise<WorkoutSet | null> => {
    unlockAudio() // inside a tap, so iOS allows the rest timer's beep later
    let saved: WorkoutSet | null = null
    try {
      saved = await api.addSet(id, input)
      // No rest after a run or a ride, nor after the very last set
      if (workoutDone) restTimer.stop()
      afterSetsAdded([saved], input.durationSec == null && !workoutDone)
      setNewSetId(saved.id)
      if (workoutDone && !saved.newPersonalRecord) offerUndo(saved)
    } catch (error) {
      toast({ message: errorMessage(error) })
    }
    await refreshAll()
    return saved
  }

  /** The big screen's last set leads to the overview, which has no undo line of its own. */
  const offerUndo = (set: WorkoutSet) =>
    toast({
      message: t.repsWritten(set.durationSec != null ? formatDuration(set.durationSec) : set.reps),
      actionLabel: t.undo,
      durationMs: 6000,
      onAction: () => void undoSet(set).then(showList),
    })

  const correctSet = async (set: WorkoutSet, values: { weightKg: number; reps: number }) => {
    try {
      await api.updateSet(set.id, { exerciseId: set.exerciseId, rpe: set.rpe, ...values })
    } catch (error) {
      toast({ message: errorMessage(error) })
    }
    await refreshAll()
  }

  /** "Undo" right after a tap: nothing to confirm, the set is seconds old. */
  const undoSet = async (set: WorkoutSet) => {
    if (set.newPersonalRecord) dismissRecord.current?.()
    try {
      await api.deleteSet(set.id)
    } catch (error) {
      toast({ message: errorMessage(error) })
    }
    await refreshAll()
  }

  /** Hides the set at once and only deletes it for good if the undo window passes. */
  const deleteSet = (set: WorkoutSet) => {
    setEditor(null)
    setPendingDelete((s) => new Set(s).add(set.id))
    const restore = () =>
      setPendingDelete((s) => {
        const next = new Set(s)
        next.delete(set.id)
        return next
      })
    toast({
      message: t.setDeleted,
      actionLabel: t.undo,
      durationMs: 5000,
      onAction: restore,
      onTimeout: () =>
        api
          .deleteSet(set.id)
          .then(refreshAll)
          .catch((error) => toast({ message: errorMessage(error) }))
          .finally(restore),
    })
  }

  /** "Bench Press #3" plus its load, so the question names exactly the set that goes. */
  const confirmSetDelete = (set: WorkoutSet, label: string) =>
    confirm({ item: label, message: `${formatLoad(set.weightKg, set.bodyweight)} × ${set.reps}` })

  const deleteWorkout = async () => {
    const name = query.data?.notes ?? t.untitledWorkout
    if (!(await confirm({ item: name, message: t.deleteWorkoutConsequence }))) return
    try {
      await api.deleteWorkout(id)
      await queryClient.invalidateQueries({ queryKey: queryKeys.workouts })
      navigate('/', { replace: true })
    } catch (error) {
      toast({ message: errorMessage(error) })
    }
  }

  const confirmEditorDelete = async (set: WorkoutSet) => {
    // Numbered like the row in the list: its place among the visible sets of the same exercise
    const sameExercise = visibleSets.filter((s) => s.exerciseId === set.exerciseId)
    const label = `${set.exerciseName} #${sameExercise.findIndex((s) => s.id === set.id) + 1}`
    if (await confirmSetDelete(set, label)) deleteSet(set)
  }

  const workout = query.data
  const visibleSets = (workout?.sets ?? []).filter((s) => !pendingDelete.has(s.id))
  const cards = buildCards(plan.data ?? [], visibleSets, {})
  const volume = workout ? visibleVolume(workout, pendingDelete, profile.data?.bodyWeightKg ?? null) : 0

  // Decided once, when the data is there: today's workout opens on the list, an old or finished one on the overview.
  // Later changes (the last set, one set fewer) must not switch the screen under the user's finger.
  if (chosenView === null && workout && plan.data && cards.length > 0) {
    setView(workout.workoutDate === todayIso() && !isMarkedFinished(id) ? { name: 'list' } : { name: 'overview' })
  }
  const showList = () => {
    window.scrollTo(0, 0)
    setView({ name: 'list' })
  }
  const showOverview = () => {
    // Nothing left to rest for, and the clock would cover the last buttons
    restTimer.stop()
    window.scrollTo(0, 0)
    setView({ name: 'overview' })
  }

  const training = chosenView?.name === 'list' && cards.length > 0

  const startRest = () => {
    unlockAudio()
    restTimer.start()
  }

  const renderSet = (set: WorkoutSet, i: number, exerciseName: string) => {
    const label = `${exerciseName} #${i + 1}`
    return (
      <SwipeToDelete key={set.id} label={label} confirm={() => confirmSetDelete(set, label)} onDelete={() => deleteSet(set)}>
        <button className={set.id === newSetId ? 'done-row new' : 'done-row'} onClick={() => setEditor({ mode: 'edit', set })} data-testid="saved-set">
          <span className="set-number num">{i + 1}</span>
          <strong className="num">
            {set.durationSec != null
              ? [formatDuration(set.durationSec), set.distanceM ? t.kmShort(formatKm(set.distanceM)) : null].filter(Boolean).join(' · ')
              : `${formatLoad(set.weightKg, set.bodyweight)} × ${set.reps}`}
          </strong>
          <CheckIcon size={20} />
        </button>
      </SwipeToDelete>
    )
  }

  return (
    <div className="page">
      <div className={training ? 'top-bar training' : 'top-bar'}>
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label={t.back}>
          ←
        </button>
        <span className="top-bar-gap" />
        {training && (
          <>
            <button type="button" className="top-bar-add" onClick={() => setAdding({ below: null })} aria-label={t.addExercise} data-testid="add-exercise-top">
              + {t.addExerciseShort}
            </button>
            <button type="button" className="quiet-btn" onClick={showOverview} data-testid="finish-workout">
              {t.finishShort}
            </button>
          </>
        )}
        {workout && (
          <Menu
            label="Menu"
            items={[
              ...(training ? [{ label: t.startRest, onSelect: startRest }] : []),
              { label: t.editWorkout, onSelect: () => setEditingWorkout(true) },
              ...(routine && cards.length > 0 ? [{ label: t.updateRoutineFromWorkout, onSelect: () => void updateRoutine() }] : []),
              ...(visibleSets.length > 0 ? [{ label: t.saveAsRoutine, onSelect: () => setSavingRoutine(true) }] : []),
              { label: t.deleteWorkout, danger: true, onSelect: () => void deleteWorkout() },
            ]}
          />
        )}
      </div>

      {query.isPending || plan.isPending ? (
        <DetailSkeleton />
      ) : !workout ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} onBack={() => goBackOrHome(navigate)} />
      ) : cards.length === 0 ? (
        <>
          <MessageState icon={<DumbbellIcon size={32} />} title={t.detailEmptyTitle} body={t.detailEmptyBody} />
          <button className="btn btn-primary btn-block big-btn" onClick={() => setAdding({ below: null })} data-testid="add-exercise">
            {t.addExercise}
          </button>
        </>
      ) : chosenView?.name === 'list' ? (
        <>
          <header className="training-head">
            <h1>{workout.notes ?? t.untitledWorkout}</h1>
            <p className="muted">{t.setsDone(visibleSets.length, visibleSets.length + cards.reduce((sum, card) => sum + openSetsOf(card, exerciseOf), 0))}</p>
          </header>
          <WorkoutMode
            plan={plan.data ?? []}
            sets={visibleSets}
            muscleOf={(exerciseId) => exerciseOf(exerciseId)?.muscleGroup ?? null}
            gearFor={(item) => gearOf(exerciseOf(item.exerciseId) ?? { id: item.exerciseId, name: item.name, bodyweight: item.bodyweight })}
            renderSet={renderSet}
            isCardio={(exerciseId) => isCardio(exerciseId, exerciseOf)}
            onLogCardio={(exerciseId) => {
              const exercise = exerciseOf(exerciseId)
              if (exercise) setEditor({ mode: 'add', exercise })
            }}
            // Always with a rest: in a workout that grows as it goes, the last open row is rarely the last set
            onLog={async (input) => void (await logSet(input, false))}
            onPlanChange={(items) => void changePlan(items)}
            onAddBelow={(below) => setAdding({ below })}
            onRemove={(card) => void removeExercise(card)}
            onBigScreen={(exerciseId) => setView({ name: 'sets', exerciseId })}
          />
          <button className="add-exercise-btn workout-add-exercise" onClick={() => setAdding({ below: null })} data-testid="add-exercise">
            + {t.addExercise}
          </button>
          <button className="btn btn-primary btn-block big-btn" onClick={showOverview} data-testid="finish-workout-bottom">
            {t.finishWorkout}
          </button>
        </>
      ) : chosenView?.name !== 'sets' ? (
        <WorkoutOverview
          workout={workout}
          cards={cards}
          exercises={exercises.data ?? []}
          volumeKg={volume}
          onOpenExercise={showList}
          onPickExercise={(exercise) => setEditor({ mode: 'add', exercise })}
          onResume={showList}
          onDone={() => {
            markFinished(id)
            navigate('/')
          }}
        />
      ) : (
        <SetScreen
          plan={plan.data ?? []}
          sets={visibleSets}
          exerciseOf={exerciseOf}
          startAt={chosenView.exerciseId}
          onLog={logSet}
          onCorrect={correctSet}
          onUndo={undoSet}
          onEditSet={(set) => setEditor({ mode: 'edit', set })}
          onPlanChange={(items) => void changePlan(items)}
          onAdd={(below) => setAdding({ below })}
          onRemove={(card) => void removeExercise(card)}
          onFinish={showOverview}
          onBack={showList}
        />
      )}

      {adding && (
        <Sheet title={t.chooseExercises} onClose={() => setAdding(null)}>
          <ExercisePicker addedIds={new Set(cards.map((card) => card.item.exerciseId))} onAdd={(picked) => void addExercises(picked)} />
        </Sheet>
      )}
      {editor && workout && (
        <SetEditorSheet
          {...editorProps(editor, visibleSets, saving)}
          onSave={saveSet}
          onDelete={editor.mode === 'edit' ? () => void confirmEditorDelete(editor.set) : undefined}
          onClose={() => setEditor(null)}
        />
      )}
      {savingRoutine && workout && <SaveAsRoutineSheet workout={workout} onClose={() => setSavingRoutine(false)} />}
      {editingWorkout && workout && <EditWorkoutSheet workout={workout} onClose={() => setEditingWorkout(false)} onSaved={refreshAll} />}
      {celebrate && <Confetti />}
    </div>
  )
}

type ExerciseLookup = (exerciseId: number) => Exercise | undefined

function isCardio(exerciseId: number, exerciseOf: ExerciseLookup) {
  const exercise = exerciseOf(exerciseId)
  return exercise !== undefined && isCardioExercise(exercise)
}

/** One run is a whole cardio exercise, however many "sets" the plan lists. */
const openSetsOf = ({ item, logged, rows }: WorkoutCard, exerciseOf: ExerciseLookup) => (isCardio(item.exerciseId, exerciseOf) ? (logged.length > 0 ? 0 : 1) : rows.length)

/** Adding pre-fills the previous set, since lifters usually repeat it; editing shows the set's values. */
function editorProps(editor: Editor, sets: WorkoutSet[], saving: boolean): Omit<SetEditorProps, 'onSave' | 'onClose' | 'onDelete'> {
  const source = editor.mode === 'edit' ? editor.set : sets.at(-1)
  const initial = {
    exerciseId: source?.exerciseId ?? null,
    exerciseName: source?.exerciseName ?? null,
    bodyweight: source?.bodyweight ?? false,
    cardio: source ? isCardioSet(source) : false,
    cardioForm: cardioFormOf(source),
    reps: source ? String(source.reps) : '',
    weight: source ? String(source.weightKg) : '',
    rpe: editor.mode === 'edit' && editor.set.rpe != null ? String(editor.set.rpe) : '',
  }
  const picked = editor.mode === 'add' ? editor.exercise : undefined
  return {
    isEditing: editor.mode === 'edit',
    isSaving: saving,
    initial: picked ? suggestedStart(picked, sets, initial.reps) : initial,
  }
}

/** The editor's text fields for a cardio set, so editing or repeating one starts from its values. */
function cardioFormOf(set: WorkoutSet | undefined) {
  if (!set?.durationSec) return undefined
  return {
    duration: formatDuration(set.durationSec),
    distance: set.distanceM ? String(set.distanceM / 1000) : '',
    calories: set.calories != null ? String(set.calories) : '',
  }
}

/**
 * A suggestion from the muscle map starts from its own last set in this workout. Without one the weight is left
 * empty rather than carried over from another exercise: 80 kg from a bench press means nothing on a cable crunch.
 */
function suggestedStart(picked: Exercise, sets: WorkoutSet[], reps: string): SetEditorProps['initial'] {
  const last = sets.filter((set) => set.exerciseId === picked.id).at(-1)
  return {
    exerciseId: picked.id,
    exerciseName: picked.name,
    bodyweight: picked.bodyweight,
    cardio: isCardioExercise(picked),
    cardioForm: cardioFormOf(last),
    reps: last ? String(last.reps) : reps,
    weight: last ? String(last.weightKg) : weightAfterPick('', !picked.bodyweight, picked),
    rpe: '',
  }
}

function EditWorkoutSheet({ workout, onClose, onSaved }: { workout: WorkoutDetail; onClose: () => void; onSaved: () => Promise<void> }) {
  const toast = useToast()
  const [date, setDate] = useState(workout.workoutDate)
  const [notes, setNotes] = useState(workout.notes ?? '')
  const [saving, setSaving] = useState(false)

  const save = async () => {
    setSaving(true)
    try {
      await api.updateWorkout(workout.id, date, notes.trim() || null)
      await onSaved()
      onClose()
    } catch (error) {
      toast({ message: errorMessage(error) })
      setSaving(false)
    }
  }

  return (
    <Sheet title={t.editWorkout} onClose={onClose}>
      <div className="stack">
        <div className="field">
          <label htmlFor="edit-date">{t.date}</label>
          <input id="edit-date" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="edit-notes">{t.notesOptional}</label>
          <textarea id="edit-notes" value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <button className="btn btn-primary btn-block" onClick={save} disabled={saving}>
          {saving ? <span className="spinner small" /> : t.save}
        </button>
      </div>
    </Sheet>
  )
}

/** Turns this workout into a routine: with each exercise's set count and most common reps. */
function SaveAsRoutineSheet({ workout, onClose }: { workout: WorkoutDetail; onClose: () => void }) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const [name, setName] = useState(() => (workout.notes ?? '').trim().slice(0, ROUTINE_NAME_MAX))
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const save = async () => {
    const trimmed = name.trim()
    if (trimmed.length === 0 || trimmed.length > ROUTINE_NAME_MAX) {
      setError(t.errorRoutineName)
      return
    }
    setSaving(true)
    try {
      const routine = await api.routineFromWorkout(workout.id, trimmed)
      await queryClient.invalidateQueries({ queryKey: queryKeys.routines })
      toast({ message: t.routineSaved(routine.name) })
      onClose()
    } catch (e) {
      setError(errorMessage(e))
      setSaving(false)
    }
  }

  return (
    <Sheet title={t.saveAsRoutine} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          {t.saveAsRoutineBody}
        </p>
        <div className={error ? 'field invalid' : 'field'}>
          <label htmlFor="routine-from-workout-name">{t.routineName}</label>
          <input id="routine-from-workout-name" value={name} maxLength={ROUTINE_NAME_MAX} onChange={(e) => (setName(e.target.value), setError(null))} />
          {error && <span className="field-error">{error}</span>}
        </div>
        <button type="submit" className="btn btn-primary btn-block" disabled={saving} data-testid="save-routine">
          {saving ? <span className="spinner small" /> : t.save}
        </button>
      </form>
    </Sheet>
  )
}
