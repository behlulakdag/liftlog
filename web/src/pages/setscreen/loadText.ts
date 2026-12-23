import { formatKg } from '../../lib/format'
import { t } from '../../lib/i18n'
import { isOneDumbbell, pinPosition, platesPerSide, type Gear } from '../../lib/plates'

/** The sentence under the weight: how to load it, for the one who cannot (or does not want to) read the picture. */
export function loadText(kg: number | null, gear: Gear, exerciseName: string): string {
  if (gear.kind === 'plain') return t.chooseGear
  if (gear.kind === 'dumbbell') return isOneDumbbell(exerciseName) ? t.oneDumbbell : t.twoDumbbells
  if (gear.kind === 'body') return kg ? t.addedOnBelt : t.noAddedWeight
  if (gear.kind === 'stack') {
    const { slab, extraKg } = pinPosition(kg ?? 0, gear.stepKg)
    if (slab === 0) return t.noPin
    return extraKg > 0 ? t.pinAtPlus(slab, formatKg(extraKg)) : t.pinAt(slab)
  }
  if (kg !== null && kg < gear.barKg) return t.belowBar(formatKg(gear.barKg))
  const { plates, restKg } = platesPerSide(kg ?? 0, gear.barKg)
  // No plate makes up the rest, so only the plain number is true
  if (restKg > 0) return t.perSide(`${formatKg(((kg ?? 0) - gear.barKg) / 2)} kg`)
  if (plates.length === 0) return gear.barKg > 0 ? t.emptyBar : t.noPlates
  return t.perSide(plates.map((plate) => formatKg(plate)).join(' + '))
}
