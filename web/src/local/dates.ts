// Calendar dates as ISO strings ("2026-10-18"). They are the user's own days, so no time zone is involved;
// UTC is only used for the arithmetic, where every day has 24 hours.

const DAY_MS = 24 * 60 * 60 * 1000
const toMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`)

export const plusDays = (iso: string, days: number) => new Date(toMs(iso) + days * DAY_MS).toISOString().slice(0, 10)
export const daysBetween = (from: string, to: string) => Math.round((toMs(to) - toMs(from)) / DAY_MS)

/** The Monday that starts this date's week */
export const mondayOf = (iso: string) => plusDays(iso, -((new Date(toMs(iso)).getUTCDay() + 6) % 7))
