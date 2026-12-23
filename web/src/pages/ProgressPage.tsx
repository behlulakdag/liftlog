import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api } from '../api/endpoints'
import { queryKeys } from '../api/queryKeys'
import type { PersonalRecord, ProgressPoint, WeeklyVolume } from '../api/types'
import { CardioCard } from '../components/CardioCard'
import { CountUp } from '../components/CountUp'
import { MuscleMapCard } from '../components/MuscleMapCard'
import { ProgressSkeleton } from '../components/Skeletons'
import { ErrorState, MessageState } from '../components/StateViews'
import { formatKg, formatRecordSet, formatShortDate } from '../lib/format'
import { t } from '../lib/i18n'
import { chooseExercise, yDomain } from '../lib/workoutLogic'
import { ChartIcon, PersonIcon } from '../components/Icons'

const WEEKS = 8

export function ProgressPage() {
  const records = useQuery({ queryKey: [...queryKeys.stats, 'prs'], queryFn: api.personalRecords })
  const volume = useQuery({ queryKey: [...queryKeys.stats, 'volume', WEEKS], queryFn: () => api.weeklyVolume(WEEKS) })
  // An older server has no cardio endpoint: the card just stays away
  const cardio = useQuery({ queryKey: [...queryKeys.stats, 'cardio'], queryFn: api.cardioHistory, retry: false })
  const [picked, setPicked] = useState<number | null>(null)

  const selectedId = records.data ? chooseExercise(records.data, picked) : null
  const progress = useQuery({
    queryKey: [...queryKeys.stats, 'progress', selectedId],
    queryFn: () => api.progress(selectedId!),
    enabled: selectedId !== null,
  })

  const header = <ProgressHeader />

  if (records.isPending || volume.isPending) return <div className="page">{header}<ProgressSkeleton /></div>
  if (records.isError || volume.isError) {
    return (
      <div className="page">
        {header}
        <ErrorState error={records.error ?? volume.error} onRetry={() => (records.refetch(), volume.refetch())} />
      </div>
    )
  }
  if (records.data.length === 0) {
    return (
      <div className="page">
        {header}
        {/* Someone who only runs has no lifting records yet, but a cardio history */}
        {cardio.data && cardio.data.length > 0 ? (
          <CardioCard history={cardio.data} />
        ) : (
          <MessageState icon={<ChartIcon size={32} />} title={t.progressEmptyTitle} body={t.progressEmptyBody} />
        )}
      </div>
    )
  }

  const selected = records.data.find((r) => r.exerciseId === selectedId)
  return (
    <div className="page">
      {header}
      <div className="chip-row" role="tablist">
        {records.data.map((record) => (
          <button
            key={record.exerciseId}
            role="tab"
            aria-selected={record.exerciseId === selectedId}
            className={record.exerciseId === selectedId ? 'filter-chip selected' : 'filter-chip'}
            onClick={() => setPicked(record.exerciseId)}
          >
            {record.exerciseName}
          </button>
        ))}
      </div>

      {selected && <RecordHighlight record={selected} />}

      <MuscleMapCard />

      <section className="chart-card">
        <h2>{t.e1rmTitle}</h2>
        <p className="muted">{t.e1rmCaption}</p>
        {progress.isPending ? (
          <div className="spinner" style={{ margin: '40px auto' }} />
        ) : progress.isError ? (
          <ErrorState error={progress.error} onRetry={() => progress.refetch()} />
        ) : progress.data.length < 2 ? (
          <p className="muted">{t.needMoreData}</p>
        ) : (
          <OneRepMaxChart points={progress.data} />
        )}
      </section>

      {cardio.data && <CardioCard history={cardio.data} />}

      <section className="chart-card">
        <h2>{t.volumeTitle}</h2>
        <p className="muted">{t.volumeCaption}</p>
        <VolumeChart weeks={volume.data} />
      </section>

      <CompareWithFriends />

      <h2 className="section-title">{t.allRecords}</h2>
      {records.data.map((record) => (
        <div key={record.exerciseId} className="record-row">
          <div className="record-row-main">
            <strong>{record.exerciseName}</strong>
            <div className="muted" style={{ fontSize: 13 }}>
              {formatRecordSet(record)}
              {record.bodyweight && <span className="badge badge-bodyweight">{t.calisthenics}</span>}
            </div>
          </div>
          <div className="record-row-side">
            <div className="accent num">{t.kg(formatKg(record.bestEstimated1RmKg))}</div>
            <small className="muted">e1RM</small>
          </div>
        </div>
      ))}
    </div>
  )
}

/** The training comparison lives under the League tab, where someone who does not play would never look for it. */
function CompareWithFriends() {
  return (
    <Link to="/game?view=sport" className="friends-card">
      <span className="friends-card-people" aria-hidden>
        <PersonIcon />
        <PersonIcon />
      </span>
      <span className="friends-card-text">
        <strong>{t.compareWithFriends}</strong>
        <small>{t.compareWithFriendsBody}</small>
      </span>
      <span aria-hidden>›</span>
    </Link>
  )
}

function ProgressHeader() {
  return (
    <header className="page-header">
      <h1 className="page-title">{t.progressTitle}</h1>
      <p className="page-subtitle">{t.progressSubtitle}</p>
    </header>
  )
}

/** Two stat tiles; the trophy badge overlaps the corner of the first one. */
function RecordHighlight({ record }: { record: PersonalRecord }) {
  return (
    <div className="record-highlight">
      <div className="stat-tile">
        <small>{t.heaviestSet}</small>
        <strong>{formatRecordSet(record)}</strong>
        <span>
          {formatShortDate(record.heaviestDate)}
          {record.bodyweight && ` · ${t.totalLoad(formatKg(record.heaviestWeightKg))}`}
        </span>
      </div>
      <div className="stat-tile emphasized">
        <small>{t.bestE1rm}</small>
        <strong>
          <CountUp value={record.bestEstimated1RmKg} format={(n) => t.kg(formatKg(n))} />
        </strong>
        <span>{formatShortDate(record.bestEstimated1RmDate)}</span>
      </div>
    </div>
  )
}

const axisStyle = { fill: 'var(--text-muted)', fontSize: 12 }

function OneRepMaxChart({ points }: { points: ProgressPoint[] }) {
  const data = points.map((p) => ({ label: formatShortDate(p.date), value: p.estimated1RmKg }))
  return (
    <div style={{ height: 220 }} data-testid="e1rm-chart">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
          <CartesianGrid stroke="var(--outline-variant)" strokeDasharray="4 4" vertical={false} />
          <XAxis dataKey="label" tick={axisStyle} tickLine={false} axisLine={false} minTickGap={24} />
          <YAxis domain={yDomain(data.map((d) => d.value))} tick={axisStyle} tickLine={false} axisLine={false} />
          <Tooltip
            formatter={(value) => [t.kg(formatKg(Number(value))), 'e1RM']}
            contentStyle={{ background: 'var(--surface-highest)', border: 'none', borderRadius: 12 }}
            labelStyle={{ color: 'var(--text-muted)' }}
          />
          <Line type="monotone" dataKey="value" stroke="var(--primary)" strokeWidth={3} dot={{ r: 3, fill: 'var(--primary)' }} activeDot={{ r: 6 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

function VolumeChart({ weeks }: { weeks: WeeklyVolume[] }) {
  const data = weeks.map((w) => ({ label: formatShortDate(w.weekStart), value: w.volumeKg }))
  return (
    <div style={{ height: 200 }} data-testid="volume-chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
          <CartesianGrid stroke="var(--outline-variant)" strokeDasharray="4 4" vertical={false} />
          <XAxis dataKey="label" tick={axisStyle} tickLine={false} axisLine={false} minTickGap={12} />
          <YAxis tick={axisStyle} tickLine={false} axisLine={false} tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
          <Tooltip
            formatter={(value) => [t.kg(formatKg(Number(value))), t.volumeTitle]}
            contentStyle={{ background: 'var(--surface-highest)', border: 'none', borderRadius: 12 }}
            cursor={{ fill: 'var(--surface-high)' }}
          />
          <Bar dataKey="value" fill="var(--primary)" radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
