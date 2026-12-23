import { strToU8, zipSync } from 'fflate'
import type { SettingRow, Tables } from './schema'
import { estimateOneRepMax, isCardio, round2, type SetFact } from './stats'

type Cell = string | number | null | undefined

/**
 * CSV that Turkish Excel opens with a double click: a byte order mark so ç, ğ and ş survive, semicolons between
 * cells and decimal commas in numbers. Text that would run as a formula gets a leading apostrophe.
 */
export function toCsv(header: string[], rows: Cell[][]): string {
  const cell = (value: Cell) => {
    if (value == null) return ''
    if (typeof value === 'number') return String(value).replace('.', ',')
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
    return /[;"\n\r]|^\s|\s$/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
  }
  return '\uFEFF' + [header, ...rows].map((row) => row.map(cell).join(';') + '\r\n').join('')
}

export function workoutsCsv(facts: SetFact[]): string {
  const header = ['Tarih', 'Antrenman notu', 'Egzersiz', 'Set', 'Ağırlık (kg)', 'Tekrar', 'RPE', 'Vücut ağırlığı', 'Tahmini 1RM (kg)', 'Süre (dk)', 'Mesafe (km)', 'Kalori (kcal)']
  return toCsv(
    header,
    facts.map(({ set, workout, exercise, loadKg }) => {
      const start = [workout.workoutDate, workout.notes, exercise.name, set.setOrder]
      if (isCardio(exercise)) {
        const minutes = set.durationSec != null ? round2(set.durationSec / 60) : null
        return [...start, null, null, null, 'hayır', null, minutes, set.distanceM != null ? set.distanceM / 1000 : null, set.calories]
      }
      return [...start, set.weightKg, set.reps, set.rpe, exercise.bodyweight ? 'evet' : 'hayır', estimateOneRepMax(loadKg, set.reps), null, null, null]
    }),
  )
}

const byDate = <T extends { id: number | string }>(date: (row: T) => string) => (a: T, b: T) =>
  date(a) < date(b) ? -1 : date(a) > date(b) ? 1 : a.id < b.id ? -1 : 1

export function nutritionCsv(tables: Tables): string {
  const header = ['Tarih', 'Yemek', 'Miktar (g)', 'Kalori (kcal)', 'Protein (g)', 'Karbonhidrat (g)', 'Yağ (g)']
  const entries = tables.foodEntries.filter((e) => !e.deleted).sort(byDate((e) => e.entryDate))
  return toCsv(header, entries.map((e) => [e.entryDate, e.name, e.grams, e.caloriesKcal, e.proteinG, e.carbsG, e.fatG]))
}

export function everythingZip(tables: Tables, facts: SetFact[]): Uint8Array {
  const live = <T extends { deleted?: true; id: string | number }>(rows: T[]) => rows.filter((r) => !r.deleted).sort(byDate((r) => String(r.id)))
  const settings = Object.fromEntries(
    tables.settings.filter((s) => !s.deleted && s.id !== 'avatar').map(({ id, updatedAt: _, ...values }: SettingRow) => [id, values]),
  )
  return zipSync({
    'antrenman.csv': strToU8(workoutsCsv(facts)),
    'beslenme.csv': strToU8(nutritionCsv(tables)),
    'kilo.csv': strToU8(toCsv(['Tarih', 'Kilo (kg)'], live(tables.weights).map((w) => [w.id, w.weightKg]))),
    'su.csv': strToU8(toCsv(['Tarih', 'Su (ml)'], live(tables.water).map((w) => [w.id, w.waterMl]))),
    'profile.json': strToU8(JSON.stringify(settings, null, 2)),
  })
}
