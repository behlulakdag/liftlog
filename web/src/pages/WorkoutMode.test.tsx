import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PlanItem, WorkoutSet } from '../api/types'
import { t } from '../lib/i18n'
import { gearOf } from '../lib/plates'
import { WorkoutMode } from './WorkoutMode'

const run: PlanItem = { exerciseId: 9, name: 'Running', bodyweight: false, plannedSets: 3, targetReps: 10, lastSets: [], lastDate: null }
const bench: PlanItem = { exerciseId: 1, name: 'Bench Press', bodyweight: false, plannedSets: 2, targetReps: 8, lastSets: [{ weightKg: 80, reps: 8 }], lastDate: '2026-12-16' }

function renderMode({ plan = [run], sets = [] }: { plan?: PlanItem[]; sets?: WorkoutSet[] } = {}) {
  const calls = { onLog: vi.fn(), onLogCardio: vi.fn(), onPlanChange: vi.fn(), onAddBelow: vi.fn(), onRemove: vi.fn(), onBigScreen: vi.fn() }
  render(
    <WorkoutMode
      plan={plan}
      sets={sets}
      muscleOf={(id) => (id === 9 ? 'Cardio' : 'Chest')}
      renderSet={(set) => <div key={set.id}>logged {set.durationSec}</div>}
      isCardio={(id) => id === 9}
      gearFor={(item) => gearOf({ id: item.exerciseId, name: item.name, bodyweight: item.bodyweight })}
      {...calls}
    />,
  )
  return { user: userEvent.setup(), ...calls }
}

afterEach(cleanup)

describe('a cardio move in a workout', () => {
  it('offers one button for a time instead of weight × reps rows', async () => {
    const { user, onLog, onLogCardio } = renderMode()
    const card = screen.getByTestId('plan-card-9')
    expect(within(card).queryByRole('button', { name: t.logPlannedSet(1) })).not.toBeInTheDocument()
    await user.click(within(card).getByRole('button', { name: `+ ${t.logCardio}` }))
    expect(onLogCardio).toHaveBeenCalledWith(9)
    expect(onLog).not.toHaveBeenCalled()
  })

  it('is done once one run is logged, and still takes a second one', () => {
    renderMode({
      sets: [
        { id: 1, exerciseId: 9, exerciseName: 'Running', setOrder: 1, reps: 1, weightKg: 0, rpe: null, newPersonalRecord: false, bodyweight: false, cardio: true, durationSec: 1800, distanceM: 5000, calories: null },
      ],
    })
    const card = screen.getByTestId('plan-card-9')
    expect(card).toHaveTextContent(t.exerciseDone)
    expect(within(card).getByRole('button', { name: `+ ${t.logCardio}` })).toBeInTheDocument()
  })
})

describe('changing the workout', () => {
  it('moves a card with the arrow keys on its handle', async () => {
    const { user, onPlanChange } = renderMode({ plan: [bench, run] })
    screen.getByRole('button', { name: t.reorder('Running') }).focus()
    await user.keyboard('{ArrowUp}')
    expect(onPlanChange.mock.calls[0][0].map((i: PlanItem) => i.exerciseId)).toEqual([9, 1])
    // Already last: nothing below to swap with
    await user.keyboard('{ArrowDown}')
    expect(onPlanChange).toHaveBeenCalledTimes(1)
  })

  it('adds and takes away open sets', async () => {
    const { user, onPlanChange } = renderMode({ plan: [bench] })
    await user.click(screen.getByRole('button', { name: `${t.moreSets}: Bench Press` }))
    expect(onPlanChange.mock.calls[0][0][0].plannedSets).toBe(3)
    await user.click(screen.getByRole('button', { name: `${t.fewerSets}: Bench Press` }))
    expect(onPlanChange.mock.calls[1][0][0].plannedSets).toBe(1)
  })

  it('offers adding below and removing in the card menu', async () => {
    const { user, onAddBelow, onRemove } = renderMode({ plan: [bench, run] })
    await user.click(screen.getByRole('button', { name: t.exerciseMenu('Bench Press') }))
    await user.click(screen.getByRole('button', { name: t.addExerciseBelow }))
    expect(onAddBelow).toHaveBeenCalledWith(1)
    await user.click(screen.getByRole('button', { name: t.exerciseMenu('Running') }))
    await user.click(screen.getByRole('button', { name: t.removeFromWorkout }))
    expect(onRemove.mock.calls[0][0].item.exerciseId).toBe(9)
  })
})
