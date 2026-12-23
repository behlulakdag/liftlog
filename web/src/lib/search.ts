import type { Exercise } from '../api/types'
import { foldTurkish } from './foodCatalog'

// Search that forgives typing on a phone: Turkish letters, missing spaces, a wrong or swapped character, and
// Turkish names for exercises whose catalog name is English.

/** Letters changed, added, missing or swapped with their neighbour to get from a to b; stops counting past max. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let beforePrevious: number[] = []
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1]
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (same ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], beforePrevious[j - 2] + 1)
    }
    if (Math.min(...row) > max) return max + 1
    beforePrevious = previous
    previous = row
  }
  return previous[b.length]
}

/** Short words must be right: one wrong letter in "row" is already another word */
const allowedTypos = (word: string) => (word.length < 4 ? 0 : word.length < 8 ? 1 : 2)

/**
 * How well one typed word fits one word of a name, 0 being best; null when it does not. An unfinished word is
 * compared with the start of the name's word, so typing "benhc" already finds "bench".
 */
function wordCost(typed: string, word: string): number | null {
  if (word === typed) return 0
  if (word.startsWith(typed)) return 1
  if (typed.length >= 3 && word.includes(typed)) return 2
  const typos = allowedTypos(typed)
  if (typos === 0) return null
  let best = editDistance(typed, word, typos)
  for (let length = typed.length - 1; length <= typed.length + 1 && length < word.length; length++) {
    best = Math.min(best, editDistance(typed, word.slice(0, length), typos))
  }
  return best <= typos ? 3 + best : null
}

export const splitWords = (text: string) => foldTurkish(text).split(/\s+/).filter(Boolean)

/** Every typed word has to fit some word; null when one does not. */
export function matchCost(typed: string[], words: string[]): number | null {
  let total = 0
  for (const t of typed) {
    let best: number | null = null
    for (const word of words) {
      const cost = wordCost(t, word)
      if (cost !== null && (best === null || cost < best)) best = cost
    }
    if (best === null) return null
    total += best
  }
  return total
}

/** What people here call a movement → found in the catalog name. The left side is matched against folded names. */
const ALIASES: [name: RegExp, words: string][] = [
  [/push up/, 'şınav pushup'],
  [/pull up|chin up/, 'barfiks pullup chinup'],
  [/crunch|sit up/, 'mekik situp'],
  [/bench press/, 'göğüs pres benç bp'],
  [/overhead press|shoulder press|military/, 'omuz pres ohp'],
  [/lateral raise/, 'yan omuz açış'],
  [/front raise/, 'ön omuz açış'],
  [/rear delt|face pull|reverse/, 'arka omuz'],
  [/triceps|skull|close grip bench/, 'arka kol trisep'],
  [/curl/, 'pazu biseps ön kol'],
  [/pulldown/, 'lat çekiş sırt'],
  [/row\b/, 'kürek çekiş sırt'],
  [/fly|pec deck|crossover/, 'kelebek göğüs açış'],
  [/squat/, 'skuat çömelme'],
  [/romanian deadlift/, 'rdl'],
  [/deadlift/, 'dedlift ölü kaldırış'],
  [/lunge/, 'hamle lanç'],
  [/leg press/, 'bacak pres'],
  [/leg extension/, 'ön bacak'],
  [/leg curl/, 'arka bacak'],
  [/calf/, 'baldır kalf'],
  [/hip thrust|glute/, 'kalça'],
  [/\bdips?\b/, 'paralel'],
  [/shrug/, 'trapez omuz silkme'],
  [/running|treadmill|jog/, 'koşu koşma bant'],
  [/walk/, 'yürüyüş yürüme'],
  [/cycl|bike/, 'bisiklet'],
  [/swim/, 'yüzme'],
  [/rope/, 'ip atlama halat'],
  [/ellipt/, 'eliptik'],
  [/stair|step/, 'merdiven'],
  [/rowing/, 'kürek'],
  [/dumbbell/, 'dambıl db'],
  [/barbell/, 'halter bar bb'],
  [/cable/, 'kablo'],
  [/machine/, 'makine alet'],
  [/incline/, 'eğimli üst'],
  [/decline/, 'ters eğimli alt'],
]

const MUSCLE_WORDS: Record<string, string> = {
  Chest: 'göğüs chest',
  Back: 'sırt back kanat',
  Shoulders: 'omuz shoulders',
  Legs: 'bacak legs',
  Arms: 'kol arms',
  Core: 'karın core',
  Cardio: 'kardiyo cardio',
}

interface SearchKey {
  name: string[]
  other: string[]
}

const keys = new WeakMap<Exercise, SearchKey>()

function keyOf(exercise: Exercise): SearchKey {
  let key = keys.get(exercise)
  if (!key) {
    const name = splitWords(exercise.name)
    const spaced = name.join(' ')
    key = {
      // Neighbours joined too, so "benchpress" and "pushup" are found
      name: [...name, ...name.slice(1).map((word, i) => name[i] + word)],
      other: splitWords([...ALIASES.filter(([pattern]) => pattern.test(spaced)).map(([, words]) => words), MUSCLE_WORDS[exercise.muscleGroup ?? ''] ?? exercise.muscleGroup ?? ''].join(' ')),
    }
    keys.set(exercise, key)
  }
  return key
}

/** Best match first; with equal matches the exercises the user does most come first. */
export function searchExercises(exercises: Exercise[], query: string): Exercise[] {
  const typed = splitWords(query)
  if (typed.length === 0) return exercises
  const found: { exercise: Exercise; cost: number }[] = []
  for (const exercise of exercises) {
    const { name, other } = keyOf(exercise)
    const byName = matchCost(typed, name)
    // Found through its Turkish name or muscle: right below the matches by name, above misspelled ones
    const byAlias = byName === null || byName > 2 ? matchCost(typed, [...name, ...other]) : null
    const costs = [byName, byAlias === null ? null : byAlias + 1.5].filter((c) => c !== null)
    if (costs.length > 0) found.push({ exercise, cost: Math.min(...costs) })
  }
  // With good matches on the list, guesses at misspellings are only noise
  const best = Math.min(...found.map((f) => f.cost))
  return found
    .filter((f) => best >= 3 || f.cost < 3 * typed.length)
    .sort(
      (a, b) =>
        a.cost - b.cost ||
        Number(b.exercise.favorite ?? false) - Number(a.exercise.favorite ?? false) ||
        (b.exercise.timesUsed ?? 0) - (a.exercise.timesUsed ?? 0) ||
        // "Deadlift" before "Romanian Deadlift"; then the catalog, which starts with the basic lifts
        splitWords(a.exercise.name).length - splitWords(b.exercise.name).length ||
        a.exercise.id - b.exercise.id,
    )
    .map((f) => f.exercise)
}
