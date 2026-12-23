import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { api } from '../api/endpoints'
import { queryKeys } from '../api/queryKeys'
import type { Routine, WorkoutSummary } from '../api/types'
import { isCardioSet } from '../lib/cardio'
import { isMarkedFinished } from '../lib/finishedWorkout'
import { formatLoad } from '../lib/format'
import { giantTitle } from '../lib/giantTitle'
import { t } from '../lib/i18n'
import { setsLine, spokenName } from '../lib/progressText'
import { buildCards } from '../lib/routineLogic'
import { groupByExercise } from '../lib/workoutLogic'

const SHOWN_EXERCISES = 5

interface Line {
  key: number
  name: string
  value: string
  done?: boolean
}

/** "Gün 2 · Alt A" is day two of a program; the part people call it by is the last one. */
export function splitRoutineName(name: string): { prefix: string | null; title: string } {
  const parts = name.split(' · ')
  return parts.length > 1 ? { prefix: parts[0], title: parts.slice(1).join(' · ') } : { prefix: null, title: name }
}

/** Today's workout with sets still open, if there is one that was not closed with "Done". */
export function useWorkoutInProgress(workouts: WorkoutSummary[], today: string) {
  const candidate = workouts.find((workout) => workout.workoutDate === today && !isMarkedFinished(workout.id))
  const id = candidate?.id ?? 0
  const detail = useQuery({ queryKey: queryKeys.workout(id), queryFn: () => api.workout(id), enabled: candidate !== undefined })
  const plan = useQuery({ queryKey: queryKeys.workoutPlan(id), queryFn: () => api.workoutPlan(id), enabled: candidate !== undefined, retry: false })
  if (!candidate) return { checking: false, workout: null }
  if (detail.isPending || plan.isPending) return { checking: true, workout: null }
  const cards = buildCards(plan.data ?? [], detail.data?.sets ?? [], {})
  const open = cards.filter(({ logged, rows }) => rows.length > 0 && !logged.some(isCardioSet))
  return { checking: false, workout: open.length > 0 ? { summary: candidate, cards, setsLeft: open.reduce((sum, card) => sum + card.rows.length, 0) } : null }
}

type InProgress = NonNullable<ReturnType<typeof useWorkoutInProgress>['workout']>

/** The workout that is under way: the same screen as before starting, with what is left instead of the weights. */
export function ContinueWorkout({ workout, onChooseOther }: { workout: InProgress; onChooseOther: () => void }) {
  const lines = workout.cards.map(({ item, logged, rows }) => {
    const done = rows.length === 0 || logged.some(isCardioSet)
    return { key: item.exerciseId, name: item.name, value: done ? t.exerciseDone : `${logged.length} / ${logged.length + rows.length}`, done }
  })
  return (
    <Hero name={workout.summary.notes ?? t.untitledWorkout} lines={lines} foot={t.setsToGo(workout.setsLeft)} onChooseOther={onChooseOther}>
      <Link viewTransition to={`/workouts/${workout.summary.id}`} className="btn btn-primary btn-block big-btn" data-testid="continue-workout">
        {t.continueWorkout}
      </Link>
    </Hero>
  )
}

interface NextWorkoutProps {
  routine: Routine
  /** The last workout of this routine: where the weights and the closing line come from */
  last: WorkoutSummary | undefined
  starting: boolean
  disabled: boolean
  onStart: () => void
  onChooseOther: () => void
}

/** What is next, as large as it gets, and one button. */
export function NextWorkout({ routine, last, starting, disabled, onStart, onChooseOther }: NextWorkoutProps) {
  const lastId = last?.id ?? 0
  const detail = useQuery({ queryKey: queryKeys.workout(lastId), queryFn: () => api.workout(lastId), enabled: last !== undefined, retry: false })
  const lastGroups = groupByExercise(detail.data?.sets ?? []).filter((group) => !group.sets.some(isCardioSet))
  const lines = routine.exercises.map((exercise) => {
    const sets = lastGroups.find((group) => group.exerciseId === exercise.exerciseId)?.sets
    const heaviest = sets && Math.max(...sets.map((set) => set.weightKg))
    return { key: exercise.exerciseId, name: exercise.name, value: heaviest === undefined ? `${exercise.sets} × ${exercise.targetReps}` : formatLoad(heaviest, exercise.bodyweight) }
  })
  const first = lastGroups[0]
  const foot = first ? t.lastTimeLine(spokenName(first.exerciseName), setsLine(first.sets, first.sets[0].bodyweight)) : null
  return (
    <Hero name={routine.name} lines={lines} foot={foot} onChooseOther={onChooseOther}>
      <button type="button" className="btn btn-primary btn-block big-btn" onClick={onStart} disabled={disabled} data-testid="next-up-start">
        {starting ? t.starting : t.startNow}
      </button>
    </Hero>
  )
}

function Hero({ name, lines, foot, onChooseOther, children }: { name: string; lines: Line[]; foot: string | null; onChooseOther: () => void; children: React.ReactNode }) {
  const { prefix, title } = splitRoutineName(name)
  const giant = giantTitle(title)
  const more = lines.length - SHOWN_EXERCISES
  // Leaving one out to write "1 more" would save nothing
  const shown = more > 1 ? lines.slice(0, SHOWN_EXERCISES) : lines
  return (
    <section className="next-workout" data-testid="next-up">
      {prefix && <p className="next-workout-prefix">{prefix}</p>}
      <div className="next-workout-name">
        <h2 style={{ fontSize: `${giant.size}cqw` }}>
          {giant.lines.map((line, i) => (
            <span key={i}>{line} </span>
          ))}
        </h2>
      </div>
      <ul>
        {shown.map((line) => (
          <li key={line.key} className={line.done ? 'done' : undefined}>
            <span>{line.name}</span>
            <strong className="num">{line.value}</strong>
          </li>
        ))}
        {more > 1 && <li className="done">{t.moreExercises(more)}</li>}
      </ul>
      {children}
      <button type="button" className="quiet-btn" onClick={onChooseOther} data-testid="fab-new-workout">
        {t.chooseOther}
      </button>
      {foot && <p className="next-workout-foot">{foot}</p>}
    </section>
  )
}
