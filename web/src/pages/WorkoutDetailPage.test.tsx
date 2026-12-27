import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Exercise, PlanEntryInput, PlanItem, WorkoutDetail, WorkoutRecap, WorkoutSet } from '../api/types'
import { ConfirmProvider } from '../components/Confirm'
import { RestClockContext, RestTimerContext, ToastContext, type RestClock, type ShowToast, type ToastOptions } from '../components/contexts'
import { formatKg } from '../lib/format'
import { t } from '../lib/i18n'
import { isMarkedFinished } from '../lib/finishedWorkout'
import { formatSets } from '../lib/muscles'
import { todayIso } from '../lib/nutrition'
import { fakeServer, jsonResponse, type Handler } from '../test/fakeServer'
import { WorkoutDetailPage } from './WorkoutDetailPage'

const bench: PlanItem = {
  exerciseId: 1,
  name: 'Bench Press',
  bodyweight: false,
  plannedSets: 3,
  targetReps: 8,
  lastSets: [8, 8, 8].map((reps) => ({ weightKg: 80, reps })),
  lastDate: '2026-10-12',
}

const deadlift: PlanItem = {
  ...bench,
  exerciseId: 2,
  name: 'Deadlift',
  plannedSets: 1,
  targetReps: 5,
  lastSets: [],
  lastDate: null,
}

/** A workout started from routine 3, with a server that stores posted sets and derives the plan from them. */
function workoutServer({ routineId = 3 as number | null, plan = [bench, deadlift], notes = 'Push day', postSet, date = todayIso(), recap }: { routineId?: number | null; plan?: PlanItem[]; notes?: string | null; postSet?: Handler; date?: string; recap?: WorkoutRecap } = {}) {
  const sets: WorkoutSet[] = []
  let current = plan
  const detail = (): WorkoutDetail => ({ id: 7, workoutDate: date, notes, totalVolumeKg: 0, sets: [...sets], ...(routineId === null ? {} : { routineId }) })
  const storeSet = (body: unknown) => {
    const input = body as { exerciseId: number; reps: number; weightKg: number }
    const item = plan.find((p) => p.exerciseId === input.exerciseId)!
    const saved: WorkoutSet = { id: 100 + sets.length, exerciseName: item.name, setOrder: sets.length + 1, rpe: null, newPersonalRecord: false, bodyweight: item.bodyweight, ...input }
    sets.push(saved)
    return jsonResponse(201, saved)
  }
  const calls = fakeServer({
    'GET /api/v1/workouts/7': () => jsonResponse(200, detail()),
    'GET /api/v1/workouts/7/plan': () => jsonResponse(200, current),
    'PUT /api/v1/workouts/7/plan': (body) => {
      current = (body as PlanEntryInput[]).map((entry) => ({
        ...(plan.find((p) => p.exerciseId === entry.exerciseId) ?? { ...deadlift, name: 'Squat' }),
        exerciseId: entry.exerciseId,
        plannedSets: entry.sets,
        targetReps: entry.targetReps,
      }))
      return jsonResponse(200, current)
    },
    'GET /api/v1/routines': () => jsonResponse(200, [{ id: 3, name: 'Push A', exercises: [] }]),
    'PUT /api/v1/routines/3': (body) => jsonResponse(200, { id: 3, ...(body as object) }),
    'PUT /api/v1/sets/100': (body) => {
      sets[0] = { ...sets[0], ...(body as object) }
      return jsonResponse(200, sets[0])
    },
    ...(recap && { 'GET /api/v1/workouts/7/summary': () => jsonResponse(200, recap) }),
    'DELETE /api/v1/sets/101': () => {
      sets.splice(1, 1)
      return jsonResponse(204, undefined)
    },
    'DELETE /api/v1/sets/100': () => {
      sets.splice(0, 1)
      return jsonResponse(204, undefined)
    },
    'GET /api/v1/profile': () => jsonResponse(200, { id: 1, displayName: null, heightCm: null, bodyWeightKg: 80, avatarVersion: null }),
    'GET /api/v1/exercises': () => jsonResponse(200, [
        { id: 5, name: 'Squat', muscleGroup: 'Legs', custom: false, bodyweight: false },
        { id: 6, name: 'Running', muscleGroup: null, custom: false, bodyweight: false, equipment: 'CARDIO' },
        { id: 8, name: 'Lat Pulldown', muscleGroup: 'Back', custom: false, bodyweight: false, equipment: 'CABLE' },
      ]),
    'POST /api/v1/workouts/7/sets': (body) => (postSet ? postSet(body) : storeSet(body)),
    'POST /api/v1/routines/from-workout/7': (body) => jsonResponse(201, { id: 9, name: (body as { name: string }).name, exercises: [] }),
  })
  return { calls, storeSet }
}

const noRest: RestClock = { secondsLeft: null, length: 90, justEnded: false, adjust: () => {} }

function renderDetail({ toast = () => {}, startRest = () => {}, stopRest = () => {}, clock = noRest }: { toast?: ShowToast; startRest?: () => void; stopRest?: () => void; clock?: RestClock } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter([{ path: '/workouts/:id', element: <WorkoutDetailPage /> }, { path: '/', element: <p>home</p> }], { initialEntries: ['/workouts/7'] })
  render(
    <QueryClientProvider client={client}>
      <ToastContext.Provider value={toast}>
        <RestTimerContext.Provider value={{ start: startRest, stop: stopRest }}>
          <RestClockContext.Provider value={clock}>
            <ConfirmProvider>
              <RouterProvider router={router} />
            </ConfirmProvider>
          </RestClockContext.Provider>
        </RestTimerContext.Provider>
      </ToastContext.Provider>
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

const posts = (calls: { method: string; path: string; body: unknown }[]) => calls.filter((c) => c.method === 'POST' && c.path === '/api/v1/workouts/7/sets')
beforeEach(() => {
  localStorage.clear()
  // jsdom has no Web Audio; the page unlocks it on every tap so the rest timer can beep later
  vi.stubGlobal('AudioContext', class {
    state = 'running'
    resume() {
      return Promise.resolve()
    }
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const startsWith = (prefix: string) => (name: string) => name.startsWith(prefix)
const benchCard = () => screen.findByTestId('plan-card-1')

describe('workout list', () => {
  it('shows the open rows exactly as lifted last time, with nothing added', async () => {
    workoutServer()
    renderDetail()
    const card = await benchCard()
    expect(within(card).getByText(t.lastTime('80 kg × 8 · 8 · 8'))).toBeInTheDocument()
    expect(within(card).getAllByRole('button', { name: startsWith(t.weightKg) })).toHaveLength(3)
    expect(within(card).getAllByText(t.kg(formatKg(80)))).toHaveLength(3)
    expect(within(await screen.findByTestId('plan-card-2')).getByText(t.weightPrompt)).toBeInTheDocument()
  })

  it('logs a planned row in one request and starts the rest timer', async () => {
    const { calls } = workoutServer()
    const startRest = vi.fn()
    const user = renderDetail({ startRest })
    const card = await benchCard()

    await user.click(within(card).getByRole('button', { name: t.logPlannedSet(1) }))

    await waitFor(() => expect(within(card).queryByRole('button', { name: t.logPlannedSet(1) })).not.toBeInTheDocument())
    expect(posts(calls).map((c) => c.body)).toEqual([{ exerciseId: 1, reps: 8, weightKg: 80, rpe: null }])
    expect(startRest).toHaveBeenCalledTimes(1)
    // The row became a normal logged set and two planned rows are left
    expect(within(card).getByText(t.setsLeft(2))).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: t.logPlannedSet(2) })).toBeInTheDocument()
    // The plan was refetched after the set was saved
    expect(calls.filter((c) => c.path === '/api/v1/workouts/7/plan').length).toBeGreaterThan(1)
  })

  it('steps weight and reps without the keyboard and carries the change to later rows', async () => {
    const { calls } = workoutServer()
    const user = renderDetail()
    const card = await benchCard()

    await user.click(within(card).getAllByRole('button', { name: startsWith(t.weightKg) })[0])
    await user.click(within(card).getByRole('button', { name: t.heavier(formatKg(2.5)) }))
    await user.click(within(card).getByRole('button', { name: t.moreReps }))
    // Reps never go below 1
    for (let i = 0; i < 12; i++) await user.click(within(card).getByRole('button', { name: t.fewerReps }))
    await user.click(within(card).getByRole('button', { name: t.moreReps }))

    expect(within(card).getAllByText(t.kg(formatKg(82.5)))).toHaveLength(3)
    await user.click(within(card).getByRole('button', { name: t.logPlannedSet(1) }))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0].body).toEqual({ exerciseId: 1, reps: 2, weightKg: 82.5, rpe: null })
  })

  it('opens the steppers instead of logging when a first-time lift has no weight', async () => {
    const { calls } = workoutServer()
    const user = renderDetail()
    const card = await screen.findByTestId('plan-card-2')

    await user.click(within(card).getByRole('button', { name: t.logPlannedSet(1) }))
    expect(within(card).getByText(t.enterWeightFirst)).toBeInTheDocument()
    expect(posts(calls)).toHaveLength(0)

    // Ready to type at once, without another tap on the field
    expect(within(card).getByRole('textbox', { name: t.weightKg })).toHaveFocus()
    await user.keyboard('120')
    await user.click(within(card).getByRole('button', { name: t.logPlannedSet(1) }))
    await waitFor(() => expect(posts(calls).map((c) => c.body)).toEqual([{ exerciseId: 2, reps: 5, weightKg: 120, rpe: null }]))
    expect(await within(card).findByText(`✓ ${t.exerciseDone}`)).toBeInTheDocument()
  })

  it('never posts the same row twice on a double tap', async () => {
    let release: () => void = () => {}
    const { calls, storeSet } = workoutServer({ postSet: (body) => new Promise((resolve) => (release = () => resolve(storeSet(body)))) })
    const user = renderDetail()
    const card = await benchCard()
    const tick = within(card).getByRole('button', { name: t.logPlannedSet(1) })

    await user.dblClick(tick)
    await user.click(tick)
    expect(posts(calls)).toHaveLength(1)
    expect(tick).toBeDisabled()

    release()
    await waitFor(() => expect(within(card).getByText(t.setsLeft(2))).toBeInTheDocument())
    expect(posts(calls)).toHaveLength(1)
  })

  it('repeats bodyweight exercises without added load', async () => {
    const pullUps: PlanItem = { ...bench, exerciseId: 5, name: 'Pull-up', bodyweight: true, lastSets: [{ weightKg: 0, reps: 9 }] }
    const { calls } = workoutServer({ plan: [pullUps] })
    const user = renderDetail()
    const card = await screen.findByTestId('plan-card-5')

    expect(within(card).getAllByText(t.bodyweightOnly)).toHaveLength(3)
    await user.click(within(card).getAllByRole('button', { name: startsWith(t.addedWeightKg) })[0])
    await user.click(within(card).getByRole('button', { name: t.heavier(formatKg(2.5)) }))
    expect(within(card).getAllByText(t.bodyweightPlus(formatKg(2.5)))).toHaveLength(3)

    await user.click(within(card).getByRole('button', { name: t.logPlannedSet(1) }))
    await waitFor(() => expect(posts(calls).map((c) => c.body)).toEqual([{ exerciseId: 5, reps: 9, weightKg: 2.5, rpe: null }]))
  })

  it('lets a planned exercise get one more set than planned', async () => {
    const { calls } = workoutServer({ plan: [deadlift] })
    const user = renderDetail()
    await user.click(await screen.findByRole('button', { name: `${t.moreSets}: Deadlift` }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual([{ exerciseId: 2, sets: 2, targetReps: 5 }]))
    expect(await screen.findByRole('button', { name: t.logPlannedSet(2) })).toBeInTheDocument()
  })

  it('puts a picked exercise under the chosen card', async () => {
    const { calls } = workoutServer()
    const user = renderDetail()
    await benchCard()
    await user.click(screen.getByRole('button', { name: t.exerciseMenu('Bench Press') }))
    await user.click(screen.getByRole('button', { name: t.addExerciseBelow }))
    await user.click(await screen.findByRole('button', { name: 'Squat' }))
    await user.click(screen.getByTestId('add-selected'))
    await waitFor(() => expect(screen.getAllByTestId(/^plan-card-/).map((c) => c.dataset.testid)).toEqual(['plan-card-1', 'plan-card-5', 'plan-card-2']))
    // Never done before, so it gets as many sets as the exercise above it
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT').at(-1)?.body).toContainEqual({ exerciseId: 5, sets: 3, targetReps: null }))
  })

  it('adds an exercise at any time from the button at the top', async () => {
    workoutServer()
    const user = renderDetail()
    await benchCard()
    await user.click(screen.getByTestId('add-exercise-top'))
    await user.click(await screen.findByRole('button', { name: 'Squat' }))
    await user.click(screen.getByTestId('add-selected'))
    await waitFor(() => expect(screen.getAllByTestId(/^plan-card-/).map((c) => c.dataset.testid)).toEqual(['plan-card-1', 'plan-card-2', 'plan-card-5']))
  })

  it('keeps every set with its own weight in sight', async () => {
    workoutServer()
    const user = renderDetail()
    const card = await benchCard()
    await user.click(within(card).getByRole('button', { name: t.logPlannedSet(1) }))
    await within(card).findByTestId('saved-set')
    await user.click(within(card).getAllByRole('button', { name: startsWith(t.weightKg) })[0])
    const weight = within(card).getByRole('textbox', { name: t.weightKg })
    await user.clear(weight)
    await user.type(weight, '100')
    await user.click(within(card).getByRole('button', { name: t.logPlannedSet(2) }))
    await waitFor(() => expect(within(card).getAllByTestId('saved-set').map((row) => row.textContent)).toEqual([`1${t.kg(formatKg(80))} × 8`, `2${t.kg(formatKg(100))} × 8`]))
  })

  it('starts a rest by hand from the menu', async () => {
    workoutServer()
    const startRest = vi.fn()
    const user = renderDetail({ startRest })
    await benchCard()
    await user.click(screen.getByRole('button', { name: 'Menu' }))
    await user.click(screen.getByRole('button', { name: t.startRest }))
    expect(startRest).toHaveBeenCalledOnce()
  })

  it('gets one more set than planned', async () => {
    const { calls } = workoutServer({ plan: [deadlift] })
    const user = renderDetail()
    await user.click(await screen.findByRole('button', { name: `${t.moreSets}: Deadlift` }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toEqual([{ exerciseId: 2, sets: 2, targetReps: 5 }]))
  })

  it('types reps and weight after one tap on the number, replacing the old value', async () => {
    const { calls } = workoutServer()
    const user = renderDetail()
    const card = await benchCard()
    await user.click(within(card).getAllByRole('button', { name: startsWith(`${t.reps}:`) })[0])
    await user.keyboard('12')
    await user.click(within(card).getAllByRole('button', { name: startsWith(`${t.weightKg}:`) })[0])
    await user.keyboard('92,5')
    await user.click(within(card).getByRole('button', { name: t.logPlannedSet(1) }))
    await waitFor(() => expect(posts(calls).map((c) => c.body)).toEqual([{ exerciseId: 1, reps: 12, weightKg: 92.5, rpe: null }]))
  })

  it('keeps the row and its numbers when saving fails, so it can be tapped again', async () => {
    workoutServer({ postSet: () => jsonResponse(500, { message: 'down' }) })
    const toast = vi.fn<ShowToast>()
    const user = renderDetail({ toast })
    const card = await benchCard()
    await user.click(within(card).getByRole('button', { name: t.logPlannedSet(1) }))
    await waitFor(() => expect(toast).toHaveBeenCalled())
    await waitFor(() => expect(within(card).getByRole('button', { name: t.logPlannedSet(1) })).toBeEnabled())
  })

  it('removes an exercise with its sets only after asking', async () => {
    const { calls } = workoutServer()
    const user = renderDetail()
    const card = await benchCard()
    await user.click(within(card).getByRole('button', { name: t.logPlannedSet(1) }))
    await within(card).findByTestId('saved-set')
    await user.click(within(card).getByRole('button', { name: t.exerciseMenu('Bench Press') }))
    await user.click(screen.getByRole('button', { name: t.removeFromWorkout }))
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: t.remove }))
    await waitFor(() => expect(screen.queryByTestId('plan-card-1')).not.toBeInTheDocument())
    expect(calls.some((c) => c.method === 'DELETE')).toBe(true)
  })
})

describe('starting and finishing', () => {
  it('starts an empty workout by adding exercises', async () => {
    workoutServer({ routineId: null, plan: [] })
    const user = renderDetail()
    expect(await screen.findByText(t.detailEmptyTitle)).toBeInTheDocument()
    await user.click(screen.getByTestId('add-exercise'))
    await user.click(await screen.findByRole('button', { name: 'Squat' }))
    await user.click(screen.getByTestId('add-selected'))
    expect(await screen.findByTestId('plan-card-5')).toBeInTheDocument()
  })

  it('opens an old workout on its overview, from where an exercise can be opened again', async () => {
    workoutServer({ date: '2026-10-12' })
    const user = renderDetail()
    await user.click(await screen.findByTestId('overview-2'))
    expect(screen.getByTestId('plan-card-2')).toBeInTheDocument()
    await user.click(screen.getByTestId('finish-workout'))
    expect(screen.getByTestId('workout-overview')).toBeInTheDocument()
  })

  it('updates the routine from the workout only when asked and confirmed', async () => {
    const { calls } = workoutServer({ date: '2026-10-12' })
    const user = renderDetail()
    await screen.findByTestId('workout-overview')
    await user.click(screen.getByRole('button', { name: 'Menu' }))
    await user.click(await screen.findByRole('button', { name: t.updateRoutineFromWorkout }))
    expect(calls.some((c) => c.path === '/api/v1/routines/3')).toBe(false)
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: t.update }))
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/api/v1/routines/3')?.body).toEqual({
        name: 'Push A',
        exercises: [
          { exerciseId: 1, sets: 3, targetReps: 8 },
          { exerciseId: 2, sets: 1, targetReps: 5 },
        ],
      }),
    )
  })
})

describe('overview', () => {
  const recap: WorkoutRecap = {
    workoutId: 7,
    workoutDate: '2026-10-19',
    totalVolumeKg: 640,
    sets: 1,
    exercises: 1,
    personalRecords: [{ exerciseName: 'Bench Press', weightKg: 85, reps: 8, kind: 'WEIGHT' }],
    previousVolumeKg: 600,
    previousWorkoutId: 3,
    previousWorkoutDate: '2026-10-12',
    weekStreak: 4,
  }

  function finished() {
    const server = workoutServer({ date: '2026-10-12', recap })
    server.storeSet({ exerciseId: 1, reps: 8, weightKg: 85 })
    return server
  }

  it('says the best thing first, then each exercise against last time', async () => {
    finished()
    renderDetail()
    expect(await screen.findByTestId('workout-overview')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(t.headlineKg('Bench', formatKg(85)))
    expect(await screen.findByText(`${t.recordWord}, ${t.kgMore(formatKg(5))}`)).toBeInTheDocument()
    expect(screen.getByTestId('overview-1')).toHaveTextContent(`${t.kg(formatKg(85))} × 8`)
    expect(screen.getByTestId('overview-2')).toHaveTextContent(t.notDone)
    expect(screen.getByTestId('overview-totals')).toHaveTextContent(`${t.recapVsLast('+40')} · ${t.sets(1)} · ${t.streakWeeks(4)}`)
  })

  it('shares a short text, or copies it where the phone cannot share', async () => {
    finished()
    const toast = vi.fn<ShowToast>()
    const user = renderDetail({ toast })
    await user.click(await screen.findByTestId('recap-share'))
    expect(await navigator.clipboard.readText()).toContain('Bench Press')
    expect(toast).toHaveBeenCalledWith({ message: t.recapCopied })

    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    await user.click(screen.getByTestId('recap-share'))
    expect(share).toHaveBeenCalledWith({ text: expect.stringContaining(formatKg(640)) })
    Reflect.deleteProperty(navigator, 'share')
  })

  it('goes home when done and remembers that it was finished', async () => {
    finished()
    const user = renderDetail()
    await user.click(await screen.findByTestId('overview-done'))
    expect(await screen.findByText('home')).toBeInTheDocument()
    expect(isMarkedFinished(7)).toBe(true)
  })
})

describe('deleting asks first', () => {
  /** A plain workout (no routine) with one saved Bench Press set of 80 kg × 8 and nothing left to do. */
  function oneSetWorkout() {
    const server = workoutServer({ routineId: null, plan: [{ ...bench, plannedSets: 1 }] })
    server.storeSet({ exerciseId: 1, reps: 8, weightKg: 80 })
    return server
  }
  const deletes = (calls: { method: string }[]) => calls.filter((c) => c.method === 'DELETE')
  const openEditor = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByTestId('saved-set'))
    return screen.getByRole('dialog', { name: t.editSet })
  }

  it('a deleted set goes only after the confirm, behind the undo toast', async () => {
    const { calls } = oneSetWorkout()
    const toast = vi.fn<ShowToast>()
    const user = renderDetail({ toast })

    const editor = await openEditor(user)
    await user.click(within(editor).getByRole('button', { name: t.delete }))
    const dialog = screen.getByRole('alertdialog')
    expect(dialog).toHaveTextContent('Bench Press #1')
    expect(dialog).toHaveTextContent('80 kg × 8')
    await user.click(within(dialog).getByRole('button', { name: t.cancel }))
    expect(screen.getByRole('dialog', { name: t.editSet })).toBeInTheDocument()
    expect(toast).not.toHaveBeenCalled()

    await user.click(within(editor).getByRole('button', { name: t.delete }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: t.delete }))
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ message: t.setDeleted, actionLabel: t.undo }))
    expect(screen.queryByRole('dialog', { name: t.editSet })).toBeNull()
    expect(deletes(calls)).toEqual([])

    await act(async () => {
      await (toast.mock.calls[0][0] as ToastOptions).onTimeout?.()
    })
    await waitFor(() => expect(deletes(calls)).toEqual([{ method: 'DELETE', path: '/api/v1/sets/100', body: undefined }]))
  })

  it('deleting the workout from the menu needs the confirm', async () => {
    const { calls } = oneSetWorkout()
    const user = renderDetail()
    await screen.findByTestId('saved-set')

    await user.click(screen.getByRole('button', { name: 'Menu' }))
    await user.click(screen.getByRole('button', { name: t.deleteWorkout }))
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Push day')
    await user.click(screen.getByRole('button', { name: t.cancel }))
    expect(deletes(calls)).toEqual([])

    await user.click(screen.getByRole('button', { name: 'Menu' }))
    await user.click(screen.getByRole('button', { name: t.deleteWorkout }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: t.delete }))
    await waitFor(() => expect(deletes(calls)).toEqual([{ method: 'DELETE', path: '/api/v1/workouts/7', body: undefined }]))
  })
})

describe('save as routine', () => {
  it('is not offered on a workout without sets', async () => {
    workoutServer({ routineId: null, plan: [] })
    const user = renderDetail()
    await screen.findByText(t.detailEmptyTitle)
    await user.click(screen.getByRole('button', { name: 'Menu' }))
    expect(screen.getByRole('button', { name: t.editWorkout })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t.saveAsRoutine })).not.toBeInTheDocument()
  })

  it('prefills the workout note, requires a name, posts it and confirms with a toast', async () => {
    const { calls } = workoutServer()
    const toast = vi.fn<ShowToast>()
    const user = renderDetail({ toast })
    await user.click(within(await benchCard()).getByRole('button', { name: t.logPlannedSet(1) }))
    await screen.findByTestId('saved-set')
    await user.click(screen.getByTestId('finish-workout'))

    await user.click(screen.getByRole('button', { name: 'Menu' }))
    await user.click(screen.getByRole('button', { name: t.saveAsRoutine }))
    const name = screen.getByLabelText(t.routineName)
    expect(name).toHaveValue('Push day')

    await user.clear(name)
    await user.click(screen.getByTestId('save-routine'))
    expect(screen.getByText(t.errorRoutineName)).toBeInTheDocument()

    await user.type(name, 'Push A')
    await user.click(screen.getByTestId('save-routine'))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ message: t.routineSaved('Push A') }))
    expect(calls.find((c) => c.path === '/api/v1/routines/from-workout/7')?.body).toEqual({ name: 'Push A' })
  })
})

describe("the workout's muscle map", () => {
  const exercise = (id: number, name: string, equipment: Exercise['equipment'], muscles: Exercise['muscles']): Exercise => ({
    id,
    name,
    muscleGroup: null,
    custom: false,
    bodyweight: equipment === 'BODYWEIGHT',
    equipment,
    muscles,
  })
  const catalog: Exercise[] = [
    exercise(1, 'Squat', 'BARBELL', [{ muscle: 'QUADS', role: 'PRIMARY' }, { muscle: 'GLUTES', role: 'SECONDARY' }]),
    exercise(2, 'Leg Press', 'MACHINE', [{ muscle: 'QUADS', role: 'PRIMARY' }]),
    exercise(3, 'Crunch', 'BODYWEIGHT', [{ muscle: 'ABS', role: 'PRIMARY' }]),
    exercise(4, 'Cable Crunch', 'CABLE', [{ muscle: 'ABS', role: 'PRIMARY' }]),
  ]
  const squat = (id: number): WorkoutSet => ({
    id,
    exerciseId: 1,
    exerciseName: 'Squat',
    setOrder: id,
    reps: 5,
    weightKg: 120,
    rpe: null,
    newPersonalRecord: false,
    bodyweight: false,
  })

  function mapServer() {
    const sets = [squat(1), squat(2), squat(3)]
    return fakeServer({
      'GET /api/v1/workouts/7': () => jsonResponse(200, { id: 7, workoutDate: '2026-10-19', notes: 'Legs', totalVolumeKg: 1800, sets }),
      'GET /api/v1/profile': () => jsonResponse(200, { id: 1, displayName: null, heightCm: null, bodyWeightKg: 80, avatarVersion: null }),
      'GET /api/v1/exercises': () => jsonResponse(200, catalog),
      'POST /api/v1/workouts/7/sets': (body) => {
        const input = body as { exerciseId: number; reps: number; weightKg: number }
        const saved = { ...squat(10 + sets.length), ...input, exerciseName: 'Crunch', bodyweight: true }
        sets.push(saved)
        return jsonResponse(201, saved)
      },
    })
  }

  const map = async () => within(await screen.findByTestId('recap-muscles'))
  const muscle = async (name: string) => (await map()).findByRole('button', { name: new RegExp(`^${name}:`) })

  it("lists this workout's exercises with their sets for a trained muscle, and closes on a second tap", async () => {
    mapServer()
    const user = renderDetail()

    // The same wide hit areas as the Progress map, so a thin forearm is easy to tap
    await muscle(t.muscleNames.QUADS)
    expect(screen.getByTestId('recap-muscles').querySelector('[data-hit="FOREARMS"]')).not.toBeNull()
    await user.click(await muscle(t.muscleNames.QUADS))
    const panel = within((await map()).getByRole('region', { name: t.muscleNames.QUADS }))
    const inWorkout = within(panel.getByTestId('muscle-in-workout'))
    expect(inWorkout.getByText('Squat')).toBeInTheDocument()
    expect(inWorkout.getByText(t.muscleSets('3'))).toBeInTheDocument()
    expect(within(await panel.findByTestId('muscle-suggestions')).getByText('Leg Press')).toBeInTheDocument()

    // A secondary muscle counts half: three squat sets are 1.5 for the glutes
    await user.click(await muscle(t.muscleNames.GLUTES))
    const glutes = within((await map()).getByRole('region', { name: t.muscleNames.GLUTES }))
    expect(within(glutes.getByTestId('muscle-in-workout')).getByText(t.muscleSets(formatSets(1.5)))).toBeInTheDocument()

    await user.click(await muscle(t.muscleNames.GLUTES))
    expect((await map()).queryByTestId('muscle-detail')).not.toBeInTheDocument()
  })

  it('says an untrained muscle was not worked and suggests its exercises', async () => {
    mapServer()
    const user = renderDetail()

    await user.click(await muscle(t.muscleNames.ABS))
    const panel = within((await map()).getByRole('region', { name: t.muscleNames.ABS }))
    expect(panel.getByText(t.muscleNotInWorkout)).toBeInTheDocument()
    const suggestions = within(await panel.findByTestId('muscle-suggestions'))
    expect(suggestions.getByRole('button', { name: t.muscleLogExercise('Crunch') })).toBeInTheDocument()
    expect(suggestions.getByRole('button', { name: t.muscleLogExercise('Cable Crunch') })).toBeInTheDocument()
  })

  it('opens the set editor on a suggested exercise and logs a set of it', async () => {
    const calls = mapServer()
    const user = renderDetail()

    await user.click(await muscle(t.muscleNames.ABS))
    await user.click(await screen.findByRole('button', { name: t.muscleLogExercise('Crunch') }))

    const editor = within(await screen.findByRole('dialog', { name: t.addSet }))
    expect(editor.getByText('Crunch')).toBeInTheDocument()
    // Picked like in the exercise picker: reps stay, a bodyweight exercise starts at 0 kg added
    expect(editor.getByLabelText(t.reps)).toHaveValue('5')
    await user.click(editor.getByTestId('save-set'))

    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0].body).toMatchObject({ exerciseId: 3, reps: 5, weightKg: 0 })
  })

  it("starts a weighted suggestion with an empty weight, not the last exercise's load", async () => {
    mapServer()
    const user = renderDetail()

    await user.click(await muscle(t.muscleNames.ABS))
    await user.click(await screen.findByRole('button', { name: t.muscleLogExercise('Cable Crunch') }))

    const editor = within(await screen.findByRole('dialog', { name: t.addSet }))
    expect(editor.getByText('Cable Crunch')).toBeInTheDocument()
    // The squat's weight would mean nothing on a cable crunch
    expect(editor.getByLabelText(t.weightKg)).toHaveValue('')
    expect(editor.getByLabelText(t.reps)).toHaveValue('5')
  })
})
