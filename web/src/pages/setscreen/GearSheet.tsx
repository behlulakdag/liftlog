import { Sheet } from '../../components/Sheet'
import { formatKg } from '../../lib/format'
import { t } from '../../lib/i18n'
import { BAR_CHOICES, BAR_STEP_KG, DUMBBELL_CHOICES, STACK_CHOICES, type Gear, type GearKind } from '../../lib/plates'

const KINDS: { kind: GearKind; label: string; fresh: Gear }[] = [
  { kind: 'bar', label: t.gearBar, fresh: { kind: 'bar', barKg: 20, stepKg: BAR_STEP_KG } },
  { kind: 'dumbbell', label: t.gearDumbbell, fresh: { kind: 'dumbbell', barKg: 0, stepKg: 2 } },
  { kind: 'stack', label: t.gearStack, fresh: { kind: 'stack', barKg: 0, stepKg: 5 } },
]

/** What the exercise is done with in this gym: bars and machine plates do not weigh the same everywhere. */
export function GearSheet({ gear, onChange, onClose }: { gear: Gear; onChange: (gear: Gear) => void; onClose: () => void }) {
  return (
    <Sheet title={t.gearTitle} onClose={onClose}>
      <div className="gear-sheet">
        <div className="gear-kinds" role="group" aria-label={t.chooseGear}>
          {KINDS.map(({ kind, label, fresh }) => (
            <button type="button" key={kind} aria-pressed={gear.kind === kind} onClick={() => gear.kind !== kind && onChange(fresh)}>
              {label}
            </button>
          ))}
        </div>
        {gear.kind === 'bar' && (
          <Choices label={t.gearBarWeight} values={BAR_CHOICES} value={gear.barKg} zero={t.gearNoBar} onPick={(barKg) => onChange({ ...gear, barKg })} />
        )}
        {gear.kind === 'stack' && <Choices label={t.gearStackStep} values={STACK_CHOICES} value={gear.stepKg} onPick={(stepKg) => onChange({ ...gear, stepKg })} />}
        {gear.kind === 'dumbbell' && (
          <Choices label={t.gearDumbbellStep} values={DUMBBELL_CHOICES} value={gear.stepKg} onPick={(stepKg) => onChange({ ...gear, stepKg })} />
        )}
        <button type="button" className="btn btn-primary btn-block" onClick={onClose}>
          {t.recapDone}
        </button>
      </div>
    </Sheet>
  )
}

function Choices({ label, values, value, zero, onPick }: { label: string; values: number[]; value: number; zero?: string; onPick: (value: number) => void }) {
  return (
    <div className="gear-choices" role="group" aria-label={label}>
      <span className="muted">{label}</span>
      <div>
        {values.map((option) => (
          <button type="button" key={option} aria-pressed={option === value} onClick={() => onPick(option)}>
            {option === 0 && zero ? zero : t.kg(formatKg(option))}
          </button>
        ))}
      </div>
    </div>
  )
}
