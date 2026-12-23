import { useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { api } from '../api/endpoints'
import { queryKeys } from '../api/queryKeys'
import type { Exercise, Page, PlanItem, SetInput, WorkoutDetail, WorkoutSet, WorkoutSummary } from '../api/types'
import { Confetti } from '../components/Confetti'
import { CountUp } from '../components/CountUp'
import { useRestTimer } from '../components/contexts'
import { Sheet } from '../components/Sheet'
import { DetailSkeleton, SetListSkeleton } from '../components/Skeletons'
import { ErrorState, MessageState } from '../components/StateViews'
import { SwipeToDelete } from '../components/SwipeToDelete'
import { useConfirm, useToast } from '../components/contexts'
import { Menu } from '../components/Menu'
import { unlockAudio, vibrate } from '../lib/feedback'
import { errorMessage, formatKg, formatLoad, formatLongDate } from '../lib/format'
import { t } from '../lib/i18n'
import { muscleStatsOfSets } from '../lib/muscles'
import { RecapMuscles } from '../components/MuscleMapCard'
import { buildCards, plannedSetsFor, ROUTINE_NAME_MAX, routineFromCards, toPlanEntries, type WorkoutCard } from '../lib/routineLogic'
import { visibleVolume, weightAfterPick } from '../lib/workoutLogic'
import { ExercisePicker } from './ExercisePicker'
import { SetEditorSheet, type SetEditorProps } from './SetEditorSheet'
import { WorkoutMode } from './WorkoutMode'
import { WorkoutRecapSheet } from './WorkoutRecapSheet'
import { CheckIcon, DumbbellIcon } from '../components/Icons'
import { goBackOrHome } from '../lib/navigation'
import { formatDuration, formatKm, formatPace, isCardioExercise, isCardioSet } from '../lib/cardio'

/** `exercise`: adding starts on it, as if it had been picked (from the muscle map's suggestions) */
type Editor = { mode: 'add'; exercise?: Exercise } | { mode: 'edit'; set: WorkoutSet }

/** Where picked exercises go: under one of the cards, or at the end */
type Adding = { below: number | null }

export function WorkoutDetailPage() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const restTimer = useRestTimer()

  const [editor, setEditor] = useState<Editor | null>(null)
  const [saving, setSaving] = useState(false)
  const [editingWorkout, setEditingWorkout] = useState(false)
  const [adding, setAdding] = useState<Adding | null>(null)
  const [savingRoutine, setSavingRoutine] = useState(false)
  const [celebrate, setCelebrate] = useState(false)
  const [finishing, setFinishing] = useState(false)
  const [newSetId, setNewSetId] = useState<number | null>(null)
  // The API flags a record only in the add response, so this page remembers which sets earned one
  const [recordSetIds, setRecordSetIds] = useState<Set<number>>(new Set())
  const [pendingDelete, setPendingDelete] = useState<Set<number>>(new Set())

  const query = useQuery({ queryKey: queryKeys.workout(id), queryFn: () => api.workout(id) })
  const profile = useQuery({ queryKey: queryKeys.profile, queryFn: api.profile, staleTime: 5 * 60_000 })
  // Sets do not carry the muscle group; the exercise catalog (shared with the picker) does
  const exercises = useQuery({ queryKey: queryKeys.exercises, queryFn: api.exercises, staleTime: 5 * 60_000 })
  const muscleOf = (exerciseId: number) => exercises.data?.find((e) => e.id === exerciseId)?.muscleGroup ?? null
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
        afterSetsAdded(saved, input.durationSec != null)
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

  /** Highlights the newest set, starts the rest timer (not after cardio) and celebrates any personal record. */
  const afterSetsAdded = (saved: WorkoutSet[], cardio: boolean) => {
    setNewSetId(saved.at(-1)!.id)
    // A run or a ride needs no rest countdown before the next exercise
    if (!cardio) restTimer.start()
    const records = saved.filter((s) => s.newPersonalRecord)
    if (records.length > 0) {
      setRecordSetIds((ids) => new Set([...ids, ...records.map((s) => s.id)]))
      setCelebrate(true)
      vibrate([30, 40, 30, 40, 80])
      setTimeout(() => setCelebrate(false), 1800)
      toast({ message: t.newPr(records[0].exerciseName), durationMs: 4500 })
    } else {
      vibrate(20)
    }
  }

  /** The ✓ of an open row: logged exactly as shown. */
  const logPlannedSet = async (input: SetInput) => {
    unlockAudio()
    try {
      afterSetsAdded([await api.addSet(id, input)], input.durationSec != null)
    } catch (error) {
      toast({ message: errorMessage(error) })
    } finally {
      await refreshAll()
    }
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
  // The list already knows date, name and totals, so the hero card can render (and be morphed into) at once
  const preview = query.isPending ? cachedSummary(queryClient.getQueryData(queryKeys.workouts), id) : undefined
  const visibleSets = (workout?.sets ?? []).filter((s) => !pendingDelete.has(s.id))
  const cards = buildCards(plan.data ?? [], visibleSets, {})
  const volume = workout ? visibleVolume(workout, pendingDelete, profile.data?.bodyWeightKg ?? null) : 0

  const renderSet = (set: WorkoutSet, i: number, exerciseName: string) => (
      <SwipeToDelete
        key={set.id}
        label={`${exerciseName} #${i + 1}`}
        confirm={() => confirmSetDelete(set, `${exerciseName} #${i + 1}`)}
        onDelete={() => deleteSet(set)}
      >
        <button
          className={set.id === newSetId ? 'set-row new' : 'set-row'}
          onClick={() => setEditor({ mode: 'edit', set })}
          data-testid="saved-set"
        >
          <span className="set-number num">
            #{i + 1}
            {recordSetIds.has(set.id) && <span className="pr-badge">{t.prBadge}</span>}
          </span>
          {isCardioSet(set) && set.durationSec != null ? (
            // A cardio set reads like a watch: time, then distance and pace when there is a distance
            <>
              <span className="set-weight num">{formatDuration(set.durationSec)}</span>
              <span className="set-reps num">{set.distanceM ? t.kmShort(formatKm(set.distanceM)) : ''}</span>
              <span className="set-rpe">
                {formatPace(set.durationSec, set.distanceM) ? t.paceShort(formatPace(set.durationSec, set.distanceM)!) : set.calories != null ? t.kcalShort(set.calories) : ''}
              </span>
            </>
          ) : (
            <>
              <span className={set.bodyweight ? 'set-weight num bodyweight' : 'set-weight num'}>{formatLoad(set.weightKg, set.bodyweight)}</span>
              <span className="set-reps num">× {set.reps}</span>
              <span className="set-rpe">{set.rpe != null ? t.rpe(formatKg(set.rpe)) : ''}</span>
            </>
          )}
          {set.id === newSetId && <SavedCheck />}
        </button>
      </SwipeToDelete>
  )

  return (
    <div className="page">
      <div className="top-bar">
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label={t.back}>
          ←
        </button>
        <h1>{t.workout}</h1>
        {workout && (
          <Menu
            label="Menu"
            items={[
              { label: t.finishWorkout, onSelect: () => setFinishing(true) },
              { label: t.editWorkout, onSelect: () => setEditingWorkout(true) },
              ...(routine && cards.length > 0 ? [{ label: t.updateRoutineFromWorkout, onSelect: () => void updateRoutine() }] : []),
              ...(visibleSets.length > 0 ? [{ label: t.saveAsRoutine, onSelect: () => setSavingRoutine(true) }] : []),
              { label: t.deleteWorkout, danger: true, onSelect: () => void deleteWorkout() },
            ]}
          />
        )}
      </div>

      {query.isPending ? (
        preview ? (
          <>
            <Summary date={preview.workoutDate} notes={preview.notes} setCount={preview.setCount} exerciseCount={preview.exerciseCount} volume={preview.totalVolumeKg} />
            <SetListSkeleton />
          </>
        ) : (
          <DetailSkeleton />
        )
      ) : !workout ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} onBack={() => goBackOrHome(navigate)} />
      ) : (
        <>
          <Summary
            date={workout.workoutDate}
            notes={workout.notes}
            setCount={visibleSets.length}
            exerciseCount={new Set(visibleSets.map((s) => s.exerciseId)).size}
            volume={volume}
            fromRoutine={routineId != null}
          />
          {cards.length > 0 ? (
            <WorkoutMode
              plan={plan.data ?? []}
              sets={visibleSets}
              muscleOf={muscleOf}
              renderSet={renderSet}
              onLog={logPlannedSet}
              isCardio={(exerciseId) => exercises.data?.some((e) => e.id === exerciseId && isCardioExercise(e)) ?? false}
              onLogCardio={(exerciseId) => {
                const exercise = exercises.data?.find((e) => e.id === exerciseId)
                if (exercise) setEditor({ mode: 'add', exercise })
              }}
              onPlanChange={(items) => void changePlan(items)}
              onAddBelow={(exerciseId) => setAdding({ below: exerciseId })}
              onRemove={(card) => void removeExercise(card)}
            />
          ) : (
            !plan.isPending && <MessageState icon={<DumbbellIcon size={32} />} title={t.detailEmptyTitle} body={t.detailEmptyBody} />
          )}
          {/* In the list, not floating: a floating button would cover the ✓ buttons on the right */}
          <button className="add-exercise-btn workout-add-exercise" onClick={() => setAdding({ below: null })} data-testid="add-exercise">
            + {t.addExercise}
          </button>
          {/* Which muscles this workout hit so far, from each exercise's muscles; no extra request */}
          {visibleSets.length > 0 && (
            <RecapMuscles
              muscles={muscleStatsOfSets(visibleSets, exercises.data ?? [])}
              onPickExercise={(exercise) => setEditor({ mode: 'add', exercise })}
            />
          )}
          {visibleSets.length > 0 && (
            <button className="finish-btn" onClick={() => setFinishing(true)} data-testid="finish-workout">
              <span className="finish-btn-front">
                <CheckIcon size={20} />
                {t.finishWorkout}
              </span>
            </button>
          )}
        </>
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
      {finishing && <WorkoutRecapSheet workoutId={id} onClose={() => setFinishing(false)} onDone={() => navigate('/')} />}
      {celebrate && <Confetti />}
    </div>
  )
}

/** Stroke draws itself in, then fades: confirms the save without another toast. */
function SavedCheck() {
  return (
    <svg className="saved-check" width="22" height="22" viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="10" />
      <path d="M7 12.5l3.2 3.2L17 9" />
    </svg>
  )
}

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

/** Hero block: date and notes on a card, with the volume on a raised tile overlapping its corner. */
function cachedSummary(cache: InfiniteData<Page<WorkoutSummary>> | undefined, id: number): WorkoutSummary | undefined {
  return cache?.pages.flatMap((page) => page.content).find((w) => w.id === id)
}

interface SummaryProps {
  date: string
  notes: string | null
  setCount: number
  exerciseCount: number
  volume: number
  fromRoutine?: boolean
}

function Summary({ date, notes, setCount, exerciseCount, volume, fromRoutine }: SummaryProps) {
  return (
    // Like the Workouts home: the day's volume is the big number, the counts a quiet line under it
    <div className="summary" style={{ viewTransitionName: 'workout-hero' }}>
      <div className="summary-date">
        {formatLongDate(date)}
        {fromRoutine && <span className="summary-routine-tag">{t.routineTag}</span>}
      </div>
      <h2 className="summary-title">{notes ?? t.untitledWorkout}</h2>
      <div className="summary-volume" aria-label={t.totalVolume}>
        <strong className="num">
          <CountUp value={volume} format={(n) => formatKg(n)} />
        </strong>{' '}
        kg
      </div>
      <div className="summary-meta">
        {t.sets(setCount)} · {t.exercises(exerciseCount)}
      </div>
    </div>
  )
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
