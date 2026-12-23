import type { Exercise } from '../api/types'

// What a weight looks like on the equipment: which plates hang on a bar, how high the pin sits in a stack.

export type GearKind = 'bar' | 'dumbbell' | 'stack' | 'body' | 'plain'

export interface Gear {
  kind: GearKind
  /** Weight of the empty bar; 0 for sleds and machines loaded with plates, where only the plates are counted */
  barKg: number
  /** What − and + change; on a stack also the weight of one slab */
  stepKg: number
}

export const BAR_CHOICES = [20, 15, 10, 0]
export const STACK_CHOICES = [2.5, 5, 7, 7.5, 10]
export const DUMBBELL_CHOICES = [1, 2, 2.5]
export const BAR_STEP_KG = 2.5

export const PLATES_KG = [20, 15, 10, 5, 2.5, 1.25]

/** Names of machines that are loaded with plates, though the catalog files them under machines. */
const PLATE_LOADED = /smith|hack squat|leg press|t-bar|landmine|plate.loaded/i
/** Dumbbell moves done with one dumbbell for both hands (or one side at a time) */
const ONE_DUMBBELL = /goblet|pullover|concentration|sumo squat|overhead dumbbell triceps|dumbbell row|single-leg/i

export function defaultGear(exercise: Pick<Exercise, 'name' | 'equipment' | 'bodyweight'>): Gear {
  if (exercise.bodyweight) return { kind: 'body', barKg: 0, stepKg: 2.5 }
  if (exercise.equipment === 'BARBELL') return { kind: 'bar', barKg: 20, stepKg: BAR_STEP_KG }
  if (exercise.equipment === 'DUMBBELL') return { kind: 'dumbbell', barKg: 0, stepKg: 2 }
  if (exercise.equipment === 'MACHINE' && PLATE_LOADED.test(exercise.name)) return { kind: 'bar', barKg: 0, stepKg: BAR_STEP_KG }
  if (exercise.equipment === 'MACHINE' || exercise.equipment === 'CABLE') return { kind: 'stack', barKg: 0, stepKg: 5 }
  // A move the user added: nothing says what it is done with until they choose
  return { kind: 'plain', barKg: 0, stepKg: 2.5 }
}

export const isOneDumbbell = (name: string) => ONE_DUMBBELL.test(name)

/** Plates for one side of the bar, heaviest first, and what is left that no plate can make up. */
export function platesPerSide(totalKg: number, barKg: number): { plates: number[]; restKg: number } {
  const plates: number[] = []
  // In hundredths of a kilo, so 1.25 never leaves float noise behind
  let left = Math.max(0, Math.round((totalKg - barKg) * 50))
  for (const plate of PLATES_KG) {
    for (const size = plate * 100; left >= size; left -= size) plates.push(plate)
  }
  return { plates, restKg: left / 100 }
}

/** The slab the pin goes under, and the small add-on when the weight falls between two slabs. */
export function pinPosition(kg: number, slabKg: number): { slab: number; extraKg: number } {
  const slab = Math.floor(Math.round((kg / slabKg) * 1000) / 1000)
  return { slab, extraKg: Math.round((kg - slab * slabKg) * 100) / 100 }
}

/** One tap on − or +. An empty weight starts at the empty bar, since nobody lifts 2.5 kg on one. */
export function nextWeight(weight: string, direction: 1 | -1, gear: Gear): string {
  if (weight === '') return direction === 1 ? String(gear.barKg || gear.stepKg) : ''
  const next = Math.round((Number(weight) + direction * gear.stepKg) * 100) / 100
  return String(Math.min(9999.99, Math.max(0, next)))
}

const GEAR_KEY = 'liftlog.gear'

/** The user's own choices per exercise. They describe the gym's equipment, so they stay on this phone. */
function savedGear(): Record<string, Gear> {
  try {
    return (JSON.parse(localStorage.getItem(GEAR_KEY) ?? '{}') as Record<string, Gear> | null) ?? {}
  } catch {
    return {}
  }
}

export const gearOf = (exercise: Pick<Exercise, 'id' | 'name' | 'equipment' | 'bodyweight'>): Gear => savedGear()[exercise.id] ?? defaultGear(exercise)

export function saveGear(exerciseId: number, gear: Gear) {
  localStorage.setItem(GEAR_KEY, JSON.stringify({ ...savedGear(), [exerciseId]: gear }))
}
