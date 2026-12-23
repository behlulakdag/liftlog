import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '../api/endpoints'
import { queryKeys } from '../api/queryKeys'
import type { SetInput } from '../api/types'
import { Sheet } from '../components/Sheet'
import { keepsKeyboard } from '../components/keyboard'
import { formatKg } from '../lib/format'
import { t } from '../lib/i18n'
import { clampSetCount, MAX_SETS_AT_ONCE, sanitizeDecimal, validateSet, type SetField, type SetForm } from '../lib/validation'
import { weightAfterPick } from '../lib/workoutLogic'
import { isCardioExercise, validateCardio, type CardioField, type CardioForm } from '../lib/cardio'
import { ExercisePicker } from './ExercisePicker'

export interface SetEditorProps {
  initial: SetForm & { exerciseName: string | null; bodyweight: boolean; cardio?: boolean; cardioForm?: CardioForm }
  isEditing: boolean
  isSaving: boolean
  /** count > 1 adds that many identical sets (add mode only) */
  onSave: (input: SetInput, count: number) => void
  onDelete?: () => void
  onClose: () => void
}

export function SetEditorSheet({ initial, isEditing, isSaving, onSave, onDelete, onClose }: SetEditorProps) {
  const [form, setForm] = useState<SetForm>(initial)
  const [exerciseName, setExerciseName] = useState(initial.exerciseName)
  const [bodyweight, setBodyweight] = useState(initial.bodyweight)
  const [cardio, setCardio] = useState(initial.cardio ?? false)
  const [cardioForm, setCardioForm] = useState<CardioForm>(initial.cardioForm ?? { duration: '', distance: '', calories: '' })
  const [cardioErrors, setCardioErrors] = useState<Set<CardioField>>(new Set())
  const [errors, setErrors] = useState<Set<SetField>>(new Set())
  const [picking, setPicking] = useState(initial.exerciseId === null)
  const [setCount, setSetCount] = useState(1)
  const [changed, setChanged] = useState(false)

  const update = (patch: Partial<SetForm>, cleared: SetField) => {
    setChanged(true)
    setForm((f) => ({ ...f, ...patch }))
    setErrors((e) => {
      const next = new Set(e)
      next.delete(cleared)
      return next
    })
  }

  const updateCardio = (patch: Partial<CardioForm>, cleared: CardioField) => {
    setChanged(true)
    setCardioForm((f) => ({ ...f, ...patch }))
    setCardioErrors((e) => {
      const next = new Set(e)
      next.delete(cleared)
      return next
    })
  }

  const submit = () => {
    if (cardio) {
      const result = validateCardio(form.exerciseId, cardioForm)
      if (!result.input) {
        setCardioErrors(result.errors)
        if (form.exerciseId === null) setErrors(new Set(['exercise']))
        return
      }
      onSave(result.input, 1)
      return
    }
    const result = validateSet(form)
    if (!result.input) {
      setErrors(result.errors)
      return
    }
    onSave(result.input, isEditing ? 1 : setCount)
  }

  if (picking) {
    return (
      <Sheet title={t.chooseExercise} onClose={form.exerciseId !== null ? () => setPicking(false) : onClose}>
        <ExercisePicker
          onPick={(exercise) => {
            update({ exerciseId: exercise.id, weight: weightAfterPick(form.weight, bodyweight, exercise) }, 'exercise')
            setExerciseName(exercise.name)
            setBodyweight(exercise.bodyweight)
            setCardio(isCardioExercise(exercise))
            setPicking(false)
          }}
          onBack={form.exerciseId !== null ? () => setPicking(false) : undefined}
        />
      </Sheet>
    )
  }

  return (
    <Sheet title={isEditing ? t.editSet : t.addSet} onClose={onClose} keepOpen={changed}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <button type="button" className={errors.has('exercise') ? 'selector invalid' : 'selector'} onClick={() => setPicking(true)}>
          <span className="selector-text">
            <span className="selector-label">{t.exercise}</span>
            <span className="selector-value">
              {exerciseName ?? t.chooseExercise}
              {bodyweight && <span className="badge badge-bodyweight">{t.calisthenics}</span>}
              {cardio && <span className="badge badge-bodyweight">{t.cardio}</span>}
            </span>
          </span>
          <span aria-hidden>›</span>
        </button>
        {cardio ? (
          <>
            <NumberField
              id="duration"
              label={t.cardioDurationLabel}
              value={cardioForm.duration}
              error={cardioErrors.has('duration') ? t.errorDuration : null}
              inputMode="decimal"
              onChange={(value) => updateCardio({ duration: value.replace(/[^\d:]/g, '').slice(0, 8) }, 'duration')}
            />
            <div className="row">
              <NumberField
                id="distance"
                label={t.distanceKmOptional}
                value={cardioForm.distance}
                error={cardioErrors.has('distance') ? t.errorDistance : null}
                inputMode="decimal"
                onChange={(value) => updateCardio({ distance: sanitizeDecimal(value, 7) }, 'distance')}
              />
              <NumberField
                id="calories"
                label={t.caloriesOptional}
                value={cardioForm.calories}
                error={cardioErrors.has('calories') ? t.cardioErrorCalories : null}
                inputMode="numeric"
                onChange={(value) => updateCardio({ calories: value.replace(/\D/g, '').slice(0, 5) }, 'calories')}
              />
            </div>
          </>
        ) : (
          <>
        <div className="row">
          <NumberField
            id="weight"
            label={bodyweight ? t.addedWeightKg : t.weightKg}
            value={form.weight}
            error={errors.has('weight') ? t.errorWeight : null}
            inputMode="decimal"
            onChange={(value) => update({ weight: sanitizeDecimal(value) }, 'weight')}
          />
          <NumberField
            id="reps"
            label={t.reps}
            value={form.reps}
            error={errors.has('reps') ? t.errorReps : null}
            inputMode="numeric"
            onChange={(value) => update({ reps: value.replace(/\D/g, '').slice(0, 4) }, 'reps')}
          />
        </div>
        {bodyweight && <BodyweightHint />}
        <div className="row">
          <NumberField
            id="rpe"
            label={t.rpeOptional}
            value={form.rpe}
            error={errors.has('rpe') ? t.errorRpe : null}
            inputMode="decimal"
            onChange={(value) => update({ rpe: sanitizeDecimal(value, 4) }, 'rpe')}
          />
          {!isEditing && <SetCountStepper value={setCount} onChange={setSetCount} />}
        </div>
          </>
        )}
        <div className="row sheet-actions">
          {isEditing && onDelete && (
            <button type="button" className="btn btn-danger" style={{ flex: 'none' }} onClick={onDelete} disabled={isSaving}>
              {t.delete}
            </button>
          )}
          <button type="submit" className="btn btn-primary btn-block" disabled={isSaving} data-testid="save-set">
            {isSaving ? <span className="spinner small" /> : setCount > 1 && !isEditing && !cardio ? t.saveSets(setCount) : t.save}
          </button>
        </div>
      </form>
    </Sheet>
  )
}

/** "4 sets × 8 reps" in one go: the same weight and reps are saved as that many sets. */
function SetCountStepper({ value, onChange }: { value: number; onChange: (count: number) => void }) {
  return (
    <div className="field">
      <span className="field-label" id="set-count-label">
        {t.setCount}
      </span>
      <div className="stepper" role="group" aria-labelledby="set-count-label">
        <button type="button" {...keepsKeyboard} onClick={() => onChange(clampSetCount(value - 1))} disabled={value <= 1} aria-label={t.fewerSets}>
          −
        </button>
        <span className="stepper-value num" aria-live="polite" key={value}>
          {value}
        </span>
        <button type="button" {...keepsKeyboard} onClick={() => onChange(clampSetCount(value + 1))} disabled={value >= MAX_SETS_AT_ONCE} aria-label={t.moreSets}>
          +
        </button>
      </div>
    </div>
  )
}

/** Explains that 0 is a valid weight here, and whether the profile weight is there to be added. */
function BodyweightHint() {
  const profile = useQuery({ queryKey: queryKeys.profile, queryFn: api.profile, staleTime: 5 * 60_000 })
  const kg = profile.data?.bodyWeightKg
  return <p className="field-hint">{kg != null ? t.bodyweightHintKnown(formatKg(kg)) : t.bodyweightHint}</p>
}

function NumberField(props: {
  id: string
  label: string
  value: string
  error: string | null
  inputMode: 'decimal' | 'numeric'
  onChange: (value: string) => void
}) {
  return (
    <div className={props.error ? 'field invalid' : 'field'}>
      <label htmlFor={props.id}>{props.label}</label>
      <input
        id={props.id}
        inputMode={props.inputMode}
        autoComplete="off"
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      />
      {props.error && <span className="field-error">{props.error}</span>}
    </div>
  )
}
