import { useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { api } from '../api/endpoints'
import { queryKeys } from '../api/queryKeys'
import type { Page, Routine, WorkoutSummary } from '../api/types'
import { Sheet } from '../components/Sheet'
import { useToast } from '../components/contexts'
import { errorMessage, formatShortDate, toIsoDate } from '../lib/format'
import { t } from '../lib/i18n'
import { planFromSets, routineSummary } from '../lib/routineLogic'
import type { RoutineTemplate } from '../lib/routineTemplates'
import { pickTemplates } from '../lib/workoutLogic'
import { TemplateCards, TemplatePreview } from './RoutineTemplates'
import { useStartRoutine } from './useStartRoutine'

/** offerTemplates: the server has routines, so a user without any is offered the ready-made templates. */
export function NewWorkoutSheet({ routines = [], offerTemplates = false, onClose }: { routines?: Routine[]; offerTemplates?: boolean; onClose: () => void }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const toast = useToast()
  const [date, setDate] = useState(() => toIsoDate(new Date()))
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState<'creating' | 'copying' | null>(null)
  const routine = useStartRoutine(onClose)
  const [template, setTemplate] = useState<RoutineTemplate | null>(null)

  const cached = queryClient.getQueryData<InfiniteData<Page<WorkoutSummary>>>(queryKeys.workouts)
  const templates = pickTemplates(cached?.pages.flatMap((page) => page.content) ?? [])

  const create = async (template: WorkoutSummary | null) => {
    if (busy) return
    setBusy(template ? 'copying' : 'creating')
    try {
      const name = notes.trim() || template?.notes || null
      // Copied as open rows, not as finished sets: nothing counts until it is ticked off
      const plan = template ? planFromSets((await api.workout(template.id)).sets) : []
      const workout = await api.createWorkout(date, name, plan)
      await queryClient.invalidateQueries({ queryKey: queryKeys.workouts })
      onClose()
      // No view transition here: WebKit's page process crashed animating into a workout list taller than the screen
      navigate(`/workouts/${workout.id}`)
    } catch (error) {
      toast({ message: errorMessage(error) })
      setBusy(null)
    }
  }

  if (template) {
    // "Add and start" uses the date picked in this sheet, like the routine buttons do
    return (
      <Sheet title={t.newWorkout} onClose={onClose}>
        <TemplatePreview template={template} backLabel={t.newWorkout} onBack={() => setTemplate(null)} onAdded={() => setTemplate(null)} onStarted={onClose} startDate={date} />
      </Sheet>
    )
  }

  return (
    <Sheet title={t.newWorkout} onClose={onClose}>
      <div className="stack">
        {routines.length === 0 && offerTemplates && (
          <section aria-label={t.readyTemplates}>
            <h3 className="section-title" style={{ margin: 0 }}>
              {t.startWithRoutine}
            </h3>
            <p className="template-strip-hint" style={{ margin: '2px 0 0' }}>
              {t.noRoutinesYet}
            </p>
            <TemplateCards variant="strip" onSelect={setTemplate} />
          </section>
        )}
        {routines.length > 0 && (
          <>
            <h3 className="section-title" style={{ margin: 0 }}>
              {t.startWithRoutine}
            </h3>
            {routines.map((r) => (
              <button
                key={r.id}
                className="template-item routine-template"
                onClick={() => routine.start(r, date)}
                disabled={busy !== null || routine.startingId !== null}
              >
                <strong>{r.name}</strong>
                <span className="muted" style={{ fontSize: 13 }}>
                  {routine.startingId === r.id ? t.starting : routineSummary(r.exercises)}
                </span>
              </button>
            ))}
          </>
        )}
        <div className="field">
          <label htmlFor="workout-date">{t.date}</label>
          <input id="workout-date" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="workout-notes">{t.notesOptional}</label>
          <textarea id="workout-notes" value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <button className="btn btn-primary btn-block" onClick={() => create(null)} disabled={busy !== null} data-testid="create-workout">
          {busy === 'creating' ? <span className="spinner small" /> : t.beginWorkout}
        </button>

        {templates.length > 0 && (
          <>
            <h3 className="section-title" style={{ margin: '12px 0 0' }}>
              {t.repeatWorkout}
            </h3>
            <p className="muted" style={{ margin: 0, fontSize: 14 }}>
              {t.repeatWorkoutBody}
            </p>
            {busy === 'copying' ? (
              <div className="row" style={{ alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                <span className="spinner small" style={{ flex: 'none' }} />
                <span className="muted" style={{ flex: 'none' }}>
                  {t.copying}
                </span>
              </div>
            ) : (
              templates.map((template) => (
                <button key={template.id} className="template-item" onClick={() => create(template)} disabled={busy !== null}>
                  <strong>{t.startFrom(template.notes ?? t.untitledWorkout)}</strong>
                  <span className="muted" style={{ fontSize: 13 }}>
                    {formatShortDate(template.workoutDate)} · {t.sets(template.setCount)} · {t.exercises(template.exerciseCount)}
                  </span>
                </button>
              ))
            )}
          </>
        )}
      </div>
    </Sheet>
  )
}
