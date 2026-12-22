import type { MetricsPeriod } from '@/types/adminMetrics'

const DAY = 86_400_000
export function kstDate(date: Date) {
  return new Date(date.getTime() + 9 * 3_600_000).toISOString().slice(0, 10)
}

/** Both calendar dates are inclusive in the UI; the API upper bound is exclusive. */
export function metricsPeriod(from: string, to: string): MetricsPeriod | null {
  const valid = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
    const date = new Date(`${value}T00:00:00+09:00`)
    return Number.isFinite(date.getTime()) && kstDate(date) === value
  }
  if (!valid(from) || !valid(to) || from > to) return null
  const nextDay = kstDate(new Date(new Date(`${to}T00:00:00+09:00`).getTime() + DAY))
  return { from: `${from}T00:00:00+09:00`, to: `${nextDay}T00:00:00+09:00` }
}
