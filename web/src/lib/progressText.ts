import type { PlanItem, WorkoutSet } from '../api/types'
import { formatKg, formatLoad } from './format'
import { t } from './i18n'

// Today against last time, one exercise at a time, in the words the finish screen uses.

type SetLike = Pick<WorkoutSet, 'weightKg' | 'reps'>

export interface Comparison {
  /** "2 tekrar fazla", "aynı", "ilk kez" … */
  change: string
  better: boolean
  /** For picking the headline: more weight beats more reps */
  score: number
  topKg: number
  repsMore: number
}

const heaviest = (sets: SetLike[]) => Math.max(...sets.map((set) => set.weightKg))
const totalReps = (sets: SetLike[]) => sets.reduce((sum, set) => sum + set.reps, 0)

export function compareWithLast(last: SetLike[], today: SetLike[]): Comparison {
  if (today.length === 0) return { change: t.notDone, better: false, score: -1, topKg: 0, repsMore: 0 }
  const topKg = heaviest(today)
  if (last.length === 0) return { change: t.firstTimeDone, better: false, score: 0, topKg, repsMore: 0 }
  const kgMore = Math.round((topKg - heaviest(last)) * 100) / 100
  const repsMore = totalReps(today) - totalReps(last)
  if (kgMore !== 0) {
    const kg = formatKg(Math.abs(kgMore))
    return { change: kgMore > 0 ? t.kgMore(kg) : t.kgLess(kg), better: kgMore > 0, score: kgMore > 0 ? 1000 + kgMore : 0, topKg, repsMore }
  }
  if (repsMore !== 0) return { change: repsMore > 0 ? t.repsMore(repsMore) : t.repsLess(-repsMore), better: repsMore > 0, score: Math.max(0, repsMore), topKg, repsMore }
  return { change: t.sameAsLast, better: false, score: 0, topKg, repsMore }
}

/** "80 kg × 8 8 8, 85 kg × 6": the weight once, then its reps, as one would write it on paper. */
export function setsLine(sets: SetLike[], bodyweight: boolean): string {
  const groups: { weightKg: number; reps: number[] }[] = []
  for (const set of sets) {
    const group = groups.at(-1)
    if (group?.weightKg === set.weightKg) group.reps.push(set.reps)
    else groups.push({ weightKg: set.weightKg, reps: [set.reps] })
  }
  return groups.map((group) => `${formatLoad(group.weightKg, bodyweight)} × ${group.reps.join(' ')}`).join(', ')
}

/** "Incline Dumbbell Press" → "Incline": the name people say out loud, for headlines that must stay short. */
export function spokenName(name: string): string {
  const short = name
    .replace(/\b(Dumbbell|Barbell|Machine|Cable|Smith)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(Bench|Incline|Decline|Overhead) (Bench )?Press$/, '$1')
  return short || name
}

/** The one thing worth saying about the workout. */
export function headlineOf(results: { item: Pick<PlanItem, 'name' | 'bodyweight'>; comparison: Comparison }[]): string {
  const done = results.filter((result) => result.comparison.score >= 0)
  if (done.length === 0) return t.headlineNothing
  const best = done.reduce((a, b) => (b.comparison.score > a.comparison.score ? b : a))
  const { item, comparison } = best
  const name = spokenName(item.name)
  if (comparison.score >= 1000) return t.headlineKg(name, item.bodyweight ? `+${formatKg(comparison.topKg)}` : formatKg(comparison.topKg))
  if (comparison.score > 0) return t.headlineReps(name, comparison.repsMore)
  if (done.every((result) => result.comparison.change === t.firstTimeDone)) return t.headlineFirst
  return done.some((result) => result.comparison.change === t.sameAsLast) ? t.headlineSame : t.headlineDone
}
