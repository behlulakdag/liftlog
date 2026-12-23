import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { api } from '../api/endpoints'
import { queryKeys } from '../api/queryKeys'
import type { Exercise } from '../api/types'
import { BodyFigureIcon, BodyweightIcon, StarIcon } from '../components/Icons'
import { ErrorState } from '../components/StateViews'
import { useToast } from '../components/contexts'
import { errorMessage } from '../lib/format'
import { t } from '../lib/i18n'
import { exercisesForMuscle, muscleName, type MapMuscle } from '../lib/muscles'
import { searchExercises } from '../lib/search'
import { groupByMuscle, matchesExerciseFilter, type ExerciseFilter } from '../lib/workoutLogic'
import { PickerMuscleMap } from './PickerMuscleMap'

const MAX_RECENT = 6

/** Most recently used first, without the favorites that already have their own section */
const recentlyUsed = (exercises: Exercise[]) =>
  exercises
    .filter((e) => e.lastUsed && !e.favorite)
    .sort((a, b) => (a.lastUsed! < b.lastUsed! ? 1 : a.lastUsed! > b.lastUsed! ? -1 : (b.timesUsed ?? 0) - (a.timesUsed ?? 0)))
    .slice(0, MAX_RECENT)

interface PickerProps {
  /** Tapping an exercise picks it right away */
  onPick?: (exercise: Exercise) => void
  /** Instead of onPick: tapping selects, and a button at the bottom adds all of them at once */
  onAdd?: (exercises: Exercise[]) => void
  /** Already on the list, so they are marked and cannot be added again (with onAdd) */
  addedIds?: Set<number>
  onBack?: () => void
}

/**
 * Searchable exercise list: favorites and recently used first, then by muscle, with machine and bodyweight filters
 * and "new exercise". The "Kas haritası" toggle opens a body map: tapping a muscle lists the exercises that work
 * it, main-muscle ones first, and the search and the filters still narrow that list.
 */
export function ExercisePicker({ onPick, onAdd, addedIds, onBack }: PickerProps) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<ExerciseFilter>('all')
  const [creating, setCreating] = useState(false)
  const [mapOpen, setMapOpen] = useState(false)
  const [muscle, setMuscle] = useState<MapMuscle | null>(null)
  const [selected, setSelected] = useState<Exercise[]>([])
  const exercises = useQuery({ queryKey: queryKeys.exercises, queryFn: api.exercises, staleTime: 5 * 60_000 })

  const choose = (exercise: Exercise) => {
    if (!onAdd) return onPick?.(exercise)
    if (addedIds?.has(exercise.id)) return
    setSelected((list) => (list.some((e) => e.id === exercise.id) ? list.filter((e) => e.id !== exercise.id) : [...list, exercise]))
  }

  const toggleFavorite = async (exercise: Exercise) => {
    const favorite = !exercise.favorite
    const show = (value: boolean) =>
      queryClient.setQueryData<Exercise[]>(queryKeys.exercises, (list) => list?.map((e) => (e.id === exercise.id ? { ...e, favorite: value } : e)))
    show(favorite)
    try {
      await api.setFavorite(exercise.id, favorite)
    } catch (error) {
      show(!favorite)
      toast({ message: errorMessage(error) })
    }
  }

  if (creating) {
    return <NewExerciseForm initialName={query} onCreated={(created) => (onAdd ? onAdd([...selected, created]) : onPick?.(created))} onCancel={() => setCreating(false)} />
  }

  const term = query.trim()
  const matching = (exercises.data ?? []).filter((e) => matchesExerciseFilter(e, filter))
  const filtered = searchExercises(matching, term)
  const toggleMap = () => {
    setMapOpen((open) => !open)
    setMuscle(null)
  }
  const pickMuscle = (picked: MapMuscle) => setMuscle((current) => (current === picked ? null : picked))
  const row = (exercise: Exercise) => (
    <ExerciseRow
      key={exercise.id}
      exercise={exercise}
      onPick={choose}
      onToggleFavorite={(e) => void toggleFavorite(e)}
      selected={onAdd ? selected.some((e) => e.id === exercise.id) : undefined}
      added={addedIds?.has(exercise.id) ?? false}
    />
  )
  const favorites = filtered.filter((e) => e.favorite)
  const recent = recentlyUsed(filtered)

  return (
    <div className="stack">
      {onBack && (
        <button className="btn-text btn" style={{ alignSelf: 'flex-start', padding: 0 }} onClick={onBack}>
          ‹ {t.back}
        </button>
      )}
      <div className="picker-search">
        <div className="field">
          <input placeholder={t.searchExercises} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t.searchExercises} type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" />
        </div>
        <button type="button" className={mapOpen ? 'filter-chip selected picker-map-toggle' : 'filter-chip picker-map-toggle'} aria-pressed={mapOpen} onClick={toggleMap}>
          <BodyFigureIcon /> {t.pickerMuscleMap}
        </button>
      </div>
      <div className="chip-row">
        <button className={filter === 'all' ? 'filter-chip selected' : 'filter-chip'} onClick={() => setFilter('all')}>
          {t.allExercises}
        </button>
        <button className={filter === 'favorite' ? 'filter-chip selected' : 'filter-chip'} onClick={() => setFilter('favorite')}>
          <StarIcon size={14} filled /> {t.favorites}
        </button>
        <button className={filter === 'machine' ? 'filter-chip selected' : 'filter-chip'} onClick={() => setFilter('machine')}>
          {t.machines}
        </button>
        <button className={filter === 'bodyweight' ? 'filter-chip selected' : 'filter-chip'} onClick={() => setFilter('bodyweight')}>
          <BodyweightIcon /> {t.calisthenics}
        </button>
        <button className={filter === 'cardio' ? 'filter-chip selected' : 'filter-chip'} onClick={() => setFilter('cardio')}>
          {t.cardio}
        </button>
        <button className="btn btn-text" style={{ marginLeft: 'auto' }} onClick={() => setCreating(true)}>
          + {t.newExercise}
        </button>
      </div>
      {mapOpen && <PickerMuscleMap selected={muscle} onSelect={pickMuscle} />}
      {muscle && (
        <div className="picker-muscle-bar">
          <strong>{t.pickerFilteredBy(muscleName(muscle))}</strong>
          <button type="button" className="btn btn-tonal" onClick={() => setMuscle(null)}>
            {t.pickerShowAll}
          </button>
        </div>
      )}
      {exercises.isPending ? (
        <div className="spinner" style={{ margin: '24px auto' }} />
      ) : exercises.isError ? (
        <ErrorState error={exercises.error} onRetry={() => exercises.refetch()} />
      ) : muscle ? (
        <MuscleExerciseList exercises={filtered} muscle={muscle} renderRow={row} />
      ) : (
        <div className="exercise-list">
          {filtered.length === 0 && <p className="muted">{term ? t.noExerciseMatches(term) : t.noFavorites}</p>}
          {term || filter === 'favorite' ? (
            // Best match first; splitting the matches by muscle would push it down the list
            filtered.map(row)
          ) : (
            <>
              {favorites.length > 0 && <PickerSection title={t.favorites}>{favorites.map(row)}</PickerSection>}
              {recent.length > 0 && <PickerSection title={t.recentExercises}>{recent.map(row)}</PickerSection>}
              {groupByMuscle(filtered).map((section) => (
                <PickerSection key={section.muscleGroup} title={t.muscleGroups[section.muscleGroup] ?? section.muscleGroup} muscle={section.muscleGroup}>
                  {section.exercises.map(row)}
                </PickerSection>
              ))}
            </>
          )}
        </div>
      )}
      {onAdd && selected.length > 0 && (
        <div className="sheet-actions">
          <button type="button" className="btn btn-primary btn-block" onClick={() => onAdd(selected)} data-testid="add-selected">
            {t.addExercises(selected.length)}
          </button>
        </div>
      )}
    </div>
  )
}

function PickerSection({ title, muscle, children }: { title: string; muscle?: string; children: ReactNode }) {
  return (
    <section className="exercise-section">
      <h4 className="exercise-section-title" data-muscle={muscle}>
        {title}
      </h4>
      {children}
    </section>
  )
}

/** The picker list while a muscle is picked: "Ana kas" exercises, then "Yardımcı" ones. */
function MuscleExerciseList({ exercises, muscle, renderRow }: {
  exercises: Exercise[]
  muscle: MapMuscle
  renderRow: (exercise: Exercise) => ReactNode
}) {
  const { primary, secondary } = exercisesForMuscle(exercises, muscle)
  const sections = [
    { role: 'primary', title: t.pickerPrimary, list: primary },
    { role: 'secondary', title: t.pickerSecondary, list: secondary },
  ].filter((section) => section.list.length > 0)
  return (
    <div className="exercise-list" data-testid="muscle-exercise-list">
      {sections.length === 0 && <p className="muted">{t.pickerNoMuscleMatches(muscleName(muscle))}</p>}
      {sections.map((section) => (
        <section key={section.role} className="exercise-section" data-role={section.role}>
          <h4 className="exercise-section-title picker-role-title" data-role={section.role}>
            {section.title} <span className="num">{section.list.length}</span>
          </h4>
          {section.list.map(renderRow)}
        </section>
      ))}
    </div>
  )
}

interface ExerciseRowProps {
  exercise: Exercise
  onPick: (exercise: Exercise) => void
  onToggleFavorite: (exercise: Exercise) => void
  /** undefined where a tap picks right away */
  selected?: boolean
  added: boolean
}

function ExerciseRow({ exercise, onPick, onToggleFavorite, selected, added }: ExerciseRowProps) {
  return (
    <div className={selected ? 'exercise-row selected' : 'exercise-row'}>
      <button className="exercise-item" onClick={() => onPick(exercise)} disabled={added && selected !== undefined} aria-pressed={selected}>
        <span className="exercise-item-name">{exercise.name}</span>
        {exercise.bodyweight && <span className="badge badge-bodyweight">{t.calisthenics}</span>}
        {exercise.equipment === 'MACHINE' && <span className="badge badge-machine">{t.machineBadge}</span>}
        {exercise.equipment === 'CABLE' && <span className="badge badge-machine">{t.cableBadge}</span>}
        {exercise.custom && <span className="badge">{t.custom}</span>}
        {added && selected !== undefined && <span className="exercise-added">{t.alreadyAdded}</span>}
        {selected && (
          <span className="exercise-check" aria-hidden>
            ✓
          </span>
        )}
      </button>
      <button
        type="button"
        className={exercise.favorite ? 'favorite-btn on' : 'favorite-btn'}
        onClick={() => onToggleFavorite(exercise)}
        aria-pressed={exercise.favorite ?? false}
        aria-label={t.favoriteExercise(exercise.name)}
      >
        <StarIcon size={20} filled={exercise.favorite} />
      </button>
    </div>
  )
}

function NewExerciseForm({ initialName, onCreated, onCancel }: { initialName: string; onCreated: (e: Exercise) => void; onCancel: () => void }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(initialName)
  const [group, setGroup] = useState('')
  const [bodyweight, setBodyweight] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const submit = async () => {
    if (!name.trim()) {
      setError(t.errorName)
      return
    }
    setSaving(true)
    try {
      const created = await api.createExercise(name.trim(), group.trim() || null, bodyweight)
      await queryClient.invalidateQueries({ queryKey: queryKeys.exercises })
      onCreated(created)
    } catch (e) {
      setError(errorMessage(e))
      setSaving(false)
    }
  }

  return (
    <div className="stack">
      <div className={error ? 'field invalid' : 'field'}>
        <label htmlFor="exercise-name">{t.exerciseName}</label>
        <input id="exercise-name" value={name} maxLength={100} onChange={(e) => (setName(e.target.value), setError(null))} />
        {error && <span className="field-error">{error}</span>}
      </div>
      <div className="field">
        <label htmlFor="exercise-group">{t.muscleGroupOptional}</label>
        <input id="exercise-group" value={group} maxLength={50} onChange={(e) => setGroup(e.target.value)} />
      </div>
      <label className="toggle-row">
        <input type="checkbox" checked={bodyweight} onChange={(e) => setBodyweight(e.target.checked)} />
        <span>
          <strong>{t.bodyweightExercise}</strong>
          <small className="muted">{t.bodyweightExerciseHint}</small>
        </span>
      </label>
      <div className="row">
        <button className="btn btn-tonal" onClick={onCancel}>
          {t.cancel}
        </button>
        <button className="btn btn-primary" onClick={submit} disabled={saving}>
          {saving ? <span className="spinner small" /> : t.create}
        </button>
      </div>
    </div>
  )
}
