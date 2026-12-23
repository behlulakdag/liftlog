import { describe, expect, it } from 'vitest'
import { AppError } from '../api/client'
import { errorMessage, formatLoad, formatRecordSet, formatRelativeTime } from './format'
import { t } from './i18n'

describe('formatLoad', () => {
  it('shows plain kilograms for regular lifts', () => {
    expect(formatLoad(100, false)).toBe(t.kg('100'))
  })

  it('reads bodyweight sets as bodyweight plus the extra load', () => {
    expect(formatLoad(0, true)).toBe(t.bodyweightOnly)
    expect(formatLoad(12.5, true)).toBe(t.bodyweightPlus('12.5'))
  })
})

describe('formatRecordSet', () => {
  it('uses the added load for bodyweight records, not the total', () => {
    const record = { heaviestWeightKg: 90, heaviestAddedKg: 10, heaviestReps: 5, bodyweight: true }
    expect(formatRecordSet(record)).toBe(`${t.bodyweightPlus('10')} × 5`)
    expect(formatRecordSet({ ...record, bodyweight: false })).toBe(t.weightTimesReps('90', 5))
  })
})

describe('errorMessage for League groups', () => {
  it('names each group rule and falls back for unknown ones', () => {
    for (const rule of ['ALREADY_IN_GROUP', 'GROUP_FULL', 'ACCOUNT_TAKEN', 'CANNOT_REMOVE_SELF']) {
      expect(errorMessage(new AppError('groupRule', rule))).toBe(t.groupRules[rule])
    }
    expect(errorMessage(new AppError('groupRule', 'SOMETHING_NEW'))).toBe(t.errorConflict)
    expect(errorMessage(new AppError('forbidden'))).toBe(t.errorForbidden)
  })
})

describe('formatRelativeTime', () => {
  it('counts minutes, hours and days', () => {
    const now = Date.UTC(2026, 11, 23, 12)
    const ago = (minutes: number) => formatRelativeTime(now - minutes * 60_000, now)
    expect(ago(0)).toBe('now')
    expect(ago(5)).toBe('5 minutes ago')
    expect(ago(150)).toBe('2 hours ago')
    expect(ago(26 * 60)).toBe('yesterday')
  })
})
