import { useQuery } from '@tanstack/react-query'
import { api } from '../api/endpoints'
import { queryKeys } from '../api/queryKeys'
import type { WorkoutSummary } from '../api/types'
import { isCardioSet } from '../lib/cardio'
import { isMarkedFinished } from '../lib/finishedWorkout'
import { buildCards } from '../lib/routineLogic'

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

export type WorkoutInProgress = NonNullable<ReturnType<typeof useWorkoutInProgress>['workout']>
