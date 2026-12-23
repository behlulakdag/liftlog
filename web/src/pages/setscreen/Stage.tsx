import type { CSSProperties } from 'react'
import type { Exercise } from '../../api/types'
import { BodyMap } from '../../components/BodyMap'
import { formatKg } from '../../lib/format'
import { t } from '../../lib/i18n'
import { foldMuscleStats, SIDE_MUSCLES, type MapMuscle } from '../../lib/muscles'
import { pinPosition, PLATES_KG, platesPerSide, type Gear } from '../../lib/plates'
import { loadText } from './loadText'

// The picture in the middle of the set screen: what the chosen weight looks like on the equipment in front of you.
// Sizes are in --u, a hundredth of the largest plate's height, so everything shrinks together on a short phone.

const PLATE_LOOKS: Record<number, { width: number; height: number; color: string; ink: string }> = {
  20: { width: 21.5, height: 100, color: '#3f78d8', ink: '#ffffff' },
  15: { width: 18.7, height: 88, color: '#e3b52f', ink: '#0e0f10' },
  10: { width: 16.8, height: 75, color: '#3f9b62', ink: '#ffffff' },
  5: { width: 13, height: 57, color: '#e9e9e4', ink: '#0e0f10' },
  2.5: { width: 11.2, height: 44, color: '#d8433b', ink: '#ffffff' },
  1.25: { width: 7.5, height: 34.6, color: '#9a9d9f', ink: '#0e0f10' },
}
/** Plates of 20 always in the page, so the usual ones can slide on; heavier lifts add more */
const HEAVY_SLOTS = 4
/** Beyond this the plates get thinner, or the sleeve would leave the screen */
const FULL_WIDTH_UNITS = 104

const units = (n: number) => `calc(var(--u) * ${n})`

export function Stage({ kg, gear, exercise }: { kg: number | null; gear: Gear; exercise: Pick<Exercise, 'name' | 'muscles'> }) {
  const weight = kg ?? 0
  return (
    <div className="stage-picture" role="img" aria-label={loadText(kg, gear, exercise.name)}>
      {gear.kind === 'bar' && <LoadedBar kg={weight} barKg={gear.barKg} />}
      {gear.kind === 'dumbbell' && <Dumbbell kg={weight} />}
      {gear.kind === 'stack' && <WeightStack kg={weight} slabKg={gear.stepKg} />}
      {gear.kind === 'body' && <BodyAndBelt kg={weight} muscles={exercise.muscles ?? []} />}
    </div>
  )
}

function Plate({ size, on, squeeze }: { size: number; on: boolean; squeeze: number }) {
  const look = PLATE_LOOKS[size]
  const style: CSSProperties = {
    width: on ? units(look.width * squeeze) : 0,
    height: units(look.height),
    marginLeft: on ? 2 : 0,
    opacity: on ? 1 : 0,
    background: look.color,
    color: look.ink,
  }
  return (
    <span className="plate" style={style} data-plate={on ? size : undefined}>
      {size >= 5 && squeeze > 0.7 ? formatKg(size) : ''}
    </span>
  )
}

/** One side of the bar, coming in from the left edge of the screen. */
function LoadedBar({ kg, barKg }: { kg: number; barKg: number }) {
  const { plates } = platesPerSide(kg, barKg)
  const count = (size: number) => plates.filter((plate) => plate === size).length
  const slots = PLATES_KG.flatMap((size) => {
    const used = count(size)
    // Every slot stays in the page (at width 0), so a plate slides on and off instead of popping in
    return Array.from({ length: Math.max(used, size === 20 ? HEAVY_SLOTS : 1) }, (_, i) => ({ key: `${size}-${i}`, size, on: i < used }))
  })
  const squeeze = Math.min(1, FULL_WIDTH_UNITS / Math.max(1, plates.reduce((sum, plate) => sum + PLATE_LOOKS[plate].width, 0)))
  return (
    <div className="bar">
      <span className="bar-shaft" />
      <span className="bar-collar" />
      {slots.map(({ key, size, on }) => (
        <Plate key={key} size={size} on={on} squeeze={squeeze} />
      ))}
      <span className="bar-clip" />
      <span className="bar-end" />
    </div>
  )
}

function Dumbbell({ kg }: { kg: number }) {
  const head = units(Math.min(96, 40 + kg * 0.85))
  const cap = units(Math.min(70, 24 + kg * 0.65))
  return (
    <div className="dumbbell">
      <span className="dumbbell-cap" style={{ height: cap }} />
      <span className="dumbbell-head" style={{ height: head }}>
        {kg > 0 && formatKg(kg)}
      </span>
      <span className="dumbbell-neck" />
      <span className="dumbbell-grip" />
      <span className="dumbbell-neck" />
      <span className="dumbbell-head" style={{ height: head }}>
        {kg > 0 && formatKg(kg)}
      </span>
      <span className="dumbbell-cap" style={{ height: cap }} />
    </div>
  )
}

const FEWEST_SLABS = 12
const MOST_SLABS = 20

/** The machine's plates seen from the front; what is lifted turns light and the pin sits under it. */
function WeightStack({ kg, slabKg }: { kg: number; slabKg: number }) {
  const { slab, extraKg } = pinPosition(kg, slabKg)
  const count = Math.min(MOST_SLABS, Math.max(FEWEST_SLABS, slab + 2))
  const picked = Math.min(slab, count)
  const slabHeight = 100 / count - 2.2
  return (
    <div className="stack-machine">
      <span className={extraKg > 0 ? 'stack-extra on' : 'stack-extra'} />
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className={i < picked ? 'slab lifted' : 'slab'}
          style={{ height: units(slabHeight), marginTop: i > 0 && i === picked ? units(8) : i > 0 ? units(1.4) : 0 }}
        >
          <span className={i === picked - 1 ? 'stack-pin in' : 'stack-pin'} />
        </span>
      ))}
    </div>
  )
}

/** Bodyweight moves have no equipment to draw: the muscles that do the work, and the plates on the belt if any. */
function BodyAndBelt({ kg, muscles }: { kg: number; muscles: NonNullable<Exercise['muscles']> }) {
  // Only the two shades of the figure matter here, not real set counts
  const shades = foldMuscleStats(muscles.map(({ muscle, role }) => ({ muscle, sets: role === 'PRIMARY' ? 9 : 1 })))
  const main = [...shades.values()].find((stat) => stat.sets >= 9)?.muscle
  const side = main && !SIDE_MUSCLES.front.includes(main as MapMuscle) ? 'back' : 'front'
  const { plates } = platesPerSide(kg * 2, 0)
  return (
    <div className="body-stage">
      <div className="belt" aria-hidden>
        <span className="belt-chain" style={{ opacity: plates.length > 0 ? 1 : 0 }} />
        {plates.map((plate, i) => (
          <Plate key={i} size={plate} on squeeze={0.9} />
        ))}
      </div>
      <BodyMap side={side} muscles={shades} scope="workout" className="body-stage-figure" />
    </div>
  )
}

const BLOCK_WIDTH = 24
const MOST_BLOCKS = 12
const MINUTES_PER_BLOCK = 5

/**
 * Kilometres lined up like plates: a whole block for each one, a thinner one for what is left over. Until a distance
 * is entered the blocks stand for five minutes each, in the grey of things that are not counted yet.
 */
export function DistanceStage({ km, minutes }: { km: number; minutes: number }) {
  const amount = Math.min(MOST_BLOCKS, km > 0 ? km : minutes / MINUTES_PER_BLOCK)
  const whole = Math.floor(amount)
  const rest = amount - whole
  const width = Math.min(BLOCK_WIDTH, 150 / Math.max(1, whole + (rest > 0 ? 1 : 0)))
  return (
    <div className="stage-picture" role="img" aria-label={km > 0 ? t.kilometres(formatKg(km)) : t.noDistance}>
      <div className={km > 0 ? 'track' : 'track time'}>
        <span className="track-line" />
        {Array.from({ length: whole }, (_, i) => (
          <span key={i} className="track-block" style={{ width: units(width) }}>
            {width > 13 && (km > 0 ? i + 1 : (i + 1) * MINUTES_PER_BLOCK)}
          </span>
        ))}
        {rest > 0 && <span className="track-block part" style={{ width: units(Math.max(2, width * rest)) }} />}
      </div>
    </div>
  )
}
