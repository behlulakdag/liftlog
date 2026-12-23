import { useState } from 'react'
import type { SetInput, WorkoutSet } from '../../api/types'
import { formatDuration, formatKm, formatPace, validateCardio } from '../../lib/cardio'
import { formatKg } from '../../lib/format'
import { t } from '../../lib/i18n'
import { stepWeight } from '../../lib/routineLogic'
import { BigNumber } from './BigNumber'
import { DistanceStage } from './Stage'

const DEFAULT_MINUTES = '30'
const KM_STEP = 0.1

interface CardioPanelProps {
  exerciseId: number
  logged: WorkoutSet[]
  disabled: boolean
  typing: boolean
  onTypingChange: (typing: boolean) => void
  onLog: (input: SetInput) => void
  onEditSet: (set: WorkoutSet) => void
}

/** A run or a ride on the set screen: minutes in place of the weight, kilometres in place of the plates. */
export function CardioPanel({ exerciseId, logged, disabled, typing, onTypingChange, onLog, onEditSet }: CardioPanelProps) {
  const last = logged.at(-1)
  const [minutes, setMinutes] = useState(() => (last?.durationSec ? String(Math.round(last.durationSec / 6) / 10) : DEFAULT_MINUTES))
  const [km, setKm] = useState(() => (last?.distanceM ? String(last.distanceM / 1000) : ''))
  const seconds = Math.round(Number(minutes) * 60)
  const { input } = validateCardio(exerciseId, { duration: seconds > 0 ? formatDuration(seconds) : '', distance: km, calories: '' })
  const pace = seconds > 0 ? formatPace(seconds, Number(km) * 1000) : null

  return (
    <>
      {!typing && (
        <div className="stage">
          <DistanceStage km={Number(km) || 0} minutes={Number(minutes) || 0} />
        </div>
      )}
      <BigNumber
        value={minutes}
        text={formatKg(Number(minutes))}
        unit={t.minutesUnit}
        label={t.cardioMinutes}
        typeLabel={`${t.cardioMinutes}: ${minutes}`}
        minusLabel={t.minutesLess}
        plusLabel={t.minutesMore}
        minusDisabled={Number(minutes) <= 1}
        onMinus={() => setMinutes(stepWeight(minutes, -1))}
        onPlus={() => setMinutes(stepWeight(minutes, 1))}
        onType={setMinutes}
        onTypingChange={onTypingChange}
      />
      <div className="second-number">
        <BigNumber
          value={km}
          text={km === '' ? '–' : formatKg(Number(km))}
          unit="km"
          label={t.cardioDistance}
          typeLabel={`${t.cardioDistance}: ${km || '–'} km`}
          minusLabel={`${t.cardioDistance} −`}
          plusLabel={`${t.cardioDistance} +`}
          minusDisabled={Number(km) <= 0}
          onMinus={() => setKm(Number(km) <= KM_STEP ? '' : stepWeight(km, -KM_STEP))}
          onPlus={() => setKm(stepWeight(km, KM_STEP))}
          onType={setKm}
          onTypingChange={onTypingChange}
        />
      </div>
      <p className="load-text">{pace ? t.paceShort(pace) : t.noDistance}</p>
      {!typing && (
        <>
          {logged.map((set) => (
            <button type="button" key={set.id} className="cardio-entry" onClick={() => onEditSet(set)} data-testid="saved-set">
              <span className="muted">{t.todayWord}</span>
              <span className="num">
                {formatDuration(set.durationSec ?? 0)}
                {set.distanceM ? ` · ${t.kmShort(formatKm(set.distanceM))}` : ''}
              </span>
            </button>
          ))}
          <button type="button" className="btn btn-primary btn-block big-btn" disabled={disabled || !input} onClick={() => input && onLog(input)} data-testid="log-cardio">
            {t.logTime}
          </button>
        </>
      )}
    </>
  )
}
