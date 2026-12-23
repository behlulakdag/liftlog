// The workout's name as large as it can be: a short one ("İtiş") fills the screen, a long one breaks into lines and
// shrinks. Sizes are in cqw, hundredths of the width available.

const LARGEST = 60
/** Average width of a Barlow Condensed Bold letter, in ems, a little generous so nothing runs off the screen */
const LETTER_EM = 0.47
const LINE_EM = 0.84
/** All lines together, so the exercises and the button stay on the first screen */
const TALLEST = 62

export interface GiantTitle {
  lines: string[]
  size: number
}

export function giantTitle(name: string): GiantTitle {
  const words = name.trim().split(/\s+/)
  let best: GiantTitle = { lines: [name], size: 0 }
  for (let count = 1; count <= Math.min(words.length, 4); count++) {
    const lines = splitEvenly(words, count)
    const longest = Math.max(...lines.map((line) => line.length))
    const size = Math.min(LARGEST, 100 / (LETTER_EM * longest), TALLEST / (LINE_EM * count))
    // One line more only when it really buys size
    if (size > best.size * 1.2) best = { lines, size: Math.round(size * 10) / 10 }
  }
  return best
}

/** The words over `count` lines so that the longest line is as short as possible. */
function splitEvenly(words: string[], count: number): string[] {
  if (count === 1) return [words.join(' ')]
  let best: string[] = []
  for (let first = 1; first <= words.length - count + 1; first++) {
    const lines = [words.slice(0, first).join(' '), ...splitEvenly(words.slice(first), count - 1)]
    if (best.length === 0 || Math.max(...lines.map((l) => l.length)) < Math.max(...best.map((l) => l.length))) best = lines
  }
  return best
}

/** "Gün 2 · Alt A" is day two of a program; the part people call it by is the last one. */
export function splitRoutineName(name: string): { prefix: string | null; title: string } {
  const parts = name.split(' · ')
  return parts.length > 1 ? { prefix: parts[0], title: parts.slice(1).join(' · ') } : { prefix: null, title: name }
}
