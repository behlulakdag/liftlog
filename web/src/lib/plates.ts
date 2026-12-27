import type { Exercise } from '../api/types'

// How far one tap on − or + goes: a bar, a dumbbell and a machine do not change by the same weight.

export interface Gear {
  /** Weight of the empty bar; 0 where only what is added counts */
  barKg: number
  /** What − and + change */
  stepKg: number
}

/** Names of machines that are loaded with plates, though the catalog files them under machines. */
const PLATE_LOADED = /smith|hack squat|leg press|t-bar|landmine|plate.loaded/i

export function gearOf(exercise: Pick<Exercise, 'name' | 'equipment' | 'bodyweight'>): Gear {
  const plates: Gear = { barKg: 0, stepKg: 2.5 }
  if (exercise.bodyweight) return plates
  if (exercise.equipment === 'BARBELL') return { barKg: 20, stepKg: 2.5 }
  if (exercise.equipment === 'DUMBBELL') return { barKg: 0, stepKg: 2 }
  if (exercise.equipment === 'MACHINE' && PLATE_LOADED.test(exercise.name)) return plates
  if (exercise.equipment === 'MACHINE' || exercise.equipment === 'CABLE') return { barKg: 0, stepKg: 5 }
  // A move the user added: nothing says what it is done with
  return plates
}

/** One tap on − or +. An empty weight starts at the empty bar, since nobody lifts 2.5 kg on one. */
export function nextWeight(weight: string, direction: 1 | -1, gear: Gear): string {
  if (weight === '') return direction === 1 ? String(gear.barKg || gear.stepKg) : ''
  const next = Math.round((Number(weight) + direction * gear.stepKg) * 100) / 100
  return String(Math.min(9999.99, Math.max(0, next)))
}
