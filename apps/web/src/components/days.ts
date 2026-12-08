// Days and times of day as the pickers hold them: a day is `YYYY-MM-DD` and a time is `HH:MM`
// on the 24-hour clock, both in the browser's own time zone. Nothing here reads the clock.

const pad = (n: number) => String(n).padStart(2, '0')

/** The local day a moment falls on. */
export const dayOf = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

/** Local noon on a day: far enough from midnight that a clock change never moves the day. */
export function dateOf(day: string): Date {
  const [y = 0, m = 1, d = 1] = day.split('-').map(Number)
  return new Date(y, m - 1, d, 12)
}

export const isDay = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text) && dayOf(dateOf(text)) === text

export function addDays(day: string, n: number): string {
  const date = dateOf(day)
  date.setDate(date.getDate() + n)
  return dayOf(date)
}

/** The same day of the month `n` months on, or that month's last day when it is shorter. */
export function addMonths(day: string, n: number): string {
  const date = dateOf(day)
  const wanted = date.getDate()
  date.setDate(1)
  date.setMonth(date.getMonth() + n)
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
  date.setDate(Math.min(wanted, last))
  return dayOf(date)
}

/** Every day of the month a day is in, and how many blank cells come before the first (Sunday first). */
export function monthOf(day: string): { days: string[]; blanks: number } {
  const first = dateOf(`${day.slice(0, 8)}01`)
  const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  return {
    days: Array.from({ length: count }, (_, i) => `${day.slice(0, 8)}${pad(i + 1)}`),
    blanks: first.getDay(),
  }
}

const SHORT = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
const LONG = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
const MONTH = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' })

/** "Sat, Jan 10, 2026" */
export const shortDay = (day: string) => SHORT.format(dateOf(day))
/** "Saturday, January 10, 2026" */
export const longDay = (day: string) => LONG.format(dateOf(day))
/** "January 2026" */
export const monthTitle = (day: string) => MONTH.format(dateOf(day))

/** "5:30 PM" for `17:30`. */
export function timeWords(time: string): string {
  const [h = 0, m = 0] = time.split(':').map(Number)
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`
}

/**
 * The time a person typed, as `HH:MM`, or null when it is not one. It takes "5", "5pm", "5:30 p",
 * "530pm", "17:30", "1730", "noon" and "midnight". With no AM or PM the hour is read on the
 * 24-hour clock, so "5" is five in the morning.
 */
export function parseTime(text: string): string | null {
  const t = text.trim().toLowerCase()
  if (t === 'noon') return '12:00'
  if (t === 'midnight') return '00:00'
  const found = /^(\d{1,2})(?:[:.]?(\d{2}))?\s*(?:([ap])\.?(?:m\.?)?)?$/.exec(t)
  if (found === null) return null
  const hour = Number(found[1])
  const minute = Number(found[2] ?? 0)
  const half = found[3]
  if (minute > 59) return null
  if (half === undefined) return hour > 23 ? null : `${pad(hour)}:${pad(minute)}`
  if (hour < 1 || hour > 12) return null
  return `${pad((hour % 12) + (half === 'p' ? 12 : 0))}:${pad(minute)}`
}

/** Every half hour of the day, from midnight. */
export const HALF_HOURS = Array.from({ length: 48 }, (_, i) => `${pad(Math.floor(i / 2))}:${i % 2 === 0 ? '00' : '30'}`)

/**
 * The times to offer for what was typed: every half hour when nothing is, and otherwise the
 * half hours that start the same way, with the exact time typed first. "5" offers both five
 * o'clocks; "5p" only the afternoon's.
 */
export function timeChoices(text: string): string[] {
  const t = text.trim().toLowerCase()
  if (t === '') return HALF_HOURS
  const exact = parseTime(t)
  const half = /[ap]/.exec(t.replace(/^[\d\s:.]*/, ''))?.[0]
  const digits = t.replace(/\D/g, '').replace(/^0+(?=\d)/, '')
  const starts = HALF_HOURS.filter((time) => {
    const words = timeWords(time)
    if (half !== undefined && !words.toLowerCase().endsWith(`${half}m`)) return false
    return digits !== '' && words.replace(/\D/g, '').startsWith(digits)
  })
  // Without AM or PM, a typed hour up to twelve could be either: offer the afternoon's too.
  const other =
    exact !== null && half === undefined && Number(exact.slice(0, 2)) >= 1 && Number(exact.slice(0, 2)) <= 11
      ? `${pad(Number(exact.slice(0, 2)) + 12)}${exact.slice(2)}`
      : null
  return [...new Set([...(exact === null ? [] : [exact]), ...(other === null ? [] : [other]), ...starts])]
}
