import { useQuery } from '@tanstack/react-query'
import { api } from '../../api/endpoints'
import { queryKeys } from '../../api/queryKeys'
import type { Exercise, WorkoutDetail, WorkoutRecap, WorkoutSet } from '../../api/types'
import { useToast } from '../../components/contexts'
import { ShareIcon } from '../../components/Icons'
import { RecapMuscles } from '../../components/MuscleMapCard'
import { formatDuration, formatKm, isCardioSet } from '../../lib/cardio'
import { formatKg, formatLongDate } from '../../lib/format'
import { t } from '../../lib/i18n'
import { muscleStatsOfSets } from '../../lib/muscles'
import { compareWithLast, headlineOf, setsLine } from '../../lib/progressText'
import { formatSignedKg, recapShareText, volumeDelta } from '../../lib/recap'
import type { WorkoutCard } from '../../lib/routineLogic'

interface WorkoutOverviewProps {
  workout: WorkoutDetail
  cards: WorkoutCard[]
  exercises: Exercise[]
  /** Kilos moved, without sets whose delete can still be undone */
  volumeKg: number
  onOpenExercise: (exerciseId: number) => void
  onPickExercise: (exercise: Exercise) => void
  onResume: () => void
  onDone: () => void
}

/** The end of a workout, and how it looks when opened again later: one sentence, then each exercise against last time. */
export function WorkoutOverview({ workout, cards, exercises, volumeKg, onOpenExercise, onPickExercise, onResume, onDone }: WorkoutOverviewProps) {
  // Records and the streak need the whole history, so the server (or the phone's own copy of it) works them out
  const recap = useQuery({ queryKey: queryKeys.workoutRecap(workout.id), queryFn: () => api.workoutRecap(workout.id), enabled: workout.sets.length > 0 })
  const share = useShareRecap()
  const sets = cards.flatMap((card) => card.logged)
  const results = cards.map((card) => ({ item: card.item, logged: card.logged, comparison: compareWithLast(card.item.lastSets, card.logged) }))
  // Minutes and kilometres have no weight to compare
  const lifted = results.filter(({ logged }) => !logged.some(isCardioSet))
  const records = new Set(recap.data?.personalRecords.map((record) => record.exerciseName))
  const headline = lifted.some(({ logged }) => logged.length > 0) || sets.length === 0 ? headlineOf(lifted) : t.headlineDone

  return (
    <div className="overview" data-testid="workout-overview">
      <p className="overview-date">
        {formatLongDate(workout.workoutDate)} · {workout.notes ?? t.untitledWorkout}
      </p>
      <h1 className="overview-headline" data-length={headline.length > 26 ? 'long' : 'short'}>
        {headline}
      </h1>
      {recap.data && sets.length > 0 && <OverviewTotals recap={recap.data} volumeKg={volumeKg} setCount={sets.length} />}

      <ul className="overview-list">
        {results.map(({ item, logged, comparison }) => {
          const cardio = logged.some(isCardioSet)
          return (
            <li key={item.exerciseId}>
              <button type="button" onClick={() => onOpenExercise(item.exerciseId)} data-testid={`overview-${item.exerciseId}`}>
                <span className="overview-row">
                  <strong>{item.name}</strong>
                  {!cardio && (
                    <span className={comparison.better || records.has(item.name) ? 'overview-change better' : 'overview-change'}>
                      {records.has(item.name) ? `${t.recordWord}, ${comparison.change}` : comparison.change}
                    </span>
                  )}
                </span>
                <span className="overview-sets num">{cardio ? logged.map(cardioText).join(', ') : setsLine(logged, item.bodyweight)}</span>
              </button>
            </li>
          )
        })}
      </ul>

      <div className="overview-actions">
        <button type="button" className="btn btn-primary btn-block big-btn" onClick={onDone} data-testid="overview-done">
          {t.recapDone}
        </button>
        <div className="overview-quiet">
          <button type="button" className="quiet-btn" onClick={onResume}>
            {t.backToWorkout}
          </button>
          {recap.data && sets.length > 0 && (
            <button type="button" className="quiet-btn" onClick={() => void share(recap.data)} data-testid="recap-share">
              <ShareIcon size={18} /> {t.recapShare}
            </button>
          )}
        </div>
      </div>

      {sets.length > 0 && <RecapMuscles muscles={muscleStatsOfSets(sets, exercises)} onPickExercise={onPickExercise} />}
    </div>
  )
}

function OverviewTotals({ recap, volumeKg, setCount }: { recap: WorkoutRecap; volumeKg: number; setCount: number }) {
  const delta = volumeDelta(recap)
  const parts = [
    t.overviewTotal(formatKg(volumeKg)),
    delta === null || delta === 0 ? null : t.recapVsLast(formatSignedKg(delta)),
    t.sets(setCount),
    recap.weekStreak > 1 ? t.streakWeeks(recap.weekStreak) : null,
  ]
  return (
    <p className="overview-totals" data-testid="overview-totals">
      {parts.filter(Boolean).join(' · ')}
    </p>
  )
}

const cardioText = (set: WorkoutSet) => [formatDuration(set.durationSec ?? 0), set.distanceM ? t.kmShort(formatKm(set.distanceM)) : null].filter(Boolean).join(' · ')

/** The phone's share sheet, or the clipboard where there is none. */
function useShareRecap() {
  const toast = useToast()
  return async (recap: WorkoutRecap) => {
    const text = recapShareText(recap)
    if (navigator.share) {
      try {
        await navigator.share({ text })
        return
      } catch (error) {
        // Closing the share sheet is not a failure; anything else falls back to copying
        if (error instanceof DOMException && error.name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(text)
      toast({ message: t.recapCopied })
    } catch {
      toast({ message: t.copyFailed })
    }
  }
}
