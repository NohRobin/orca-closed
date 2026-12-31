import { getIntlLocale } from './i18n'

// Relative-time words follow the UI language; resolve plugin tags through getIntlLocale and cache per locale for live switches.
let cached: { locale: string; formatter: Intl.RelativeTimeFormat } | null = null

export function getUiRelativeTimeFormatter(
  intlLocale: string = getIntlLocale()
): Intl.RelativeTimeFormat {
  const locale = intlLocale
  if (!cached || cached.locale !== locale) {
    cached = { locale, formatter: new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }) }
  }
  return cached.formatter
}

// Rolls days up into months and years so an old date reads "3 months ago", not "95 days ago".
export function formatUiRelativeTime(diffMs: number, intlLocale?: string): string {
  const formatter = getUiRelativeTimeFormatter(intlLocale)
  const diffMinutes = Math.round(diffMs / 60_000)
  if (Math.abs(diffMinutes) < 60) {
    return formatter.format(diffMinutes, 'minute')
  }
  const diffHours = Math.round(diffMinutes / 60)
  if (Math.abs(diffHours) < 24) {
    return formatter.format(diffHours, 'hour')
  }
  const diffDays = Math.round(diffHours / 24)
  if (Math.abs(diffDays) < 30) {
    return formatter.format(diffDays, 'day')
  }
  const diffMonths = Math.round(diffDays / 30)
  if (Math.abs(diffMonths) < 12) {
    return formatter.format(diffMonths, 'month')
  }
  return formatter.format(Math.round(diffDays / 365), 'year')
}

export function formatUiRelativeTimeFromDate(
  input: string,
  fallback = 'recently',
  intlLocale?: string
): string {
  const date = new Date(input)
  if (Number.isNaN(date.getTime())) {
    return fallback
  }
  return formatUiRelativeTime(date.getTime() - Date.now(), intlLocale)
}

type NarrowTimeUnit = 'second' | 'minute' | 'hour' | 'day'

let narrowRelativeCache: { locale: string; formatter: Intl.RelativeTimeFormat } | null = null
const narrowDurationCache = new Map<string, Intl.NumberFormat>()

// Compact relative time ("in 5m", "8h ago") in the UI language.
export function formatUiNarrowRelativeTime(
  value: number,
  unit: NarrowTimeUnit,
  intlLocale: string = getIntlLocale()
): string {
  const locale = intlLocale
  if (!narrowRelativeCache || narrowRelativeCache.locale !== locale) {
    narrowRelativeCache = {
      locale,
      formatter: new Intl.RelativeTimeFormat(locale, { numeric: 'always', style: 'narrow' })
    }
  }
  return narrowRelativeCache.formatter.format(value, unit)
}

// Compact duration ("5m", "3h") in the UI language.
export function formatUiNarrowDuration(
  value: number,
  unit: NarrowTimeUnit,
  intlLocale: string = getIntlLocale()
): string {
  const locale = intlLocale
  const key = `${locale}\0${unit}`
  let formatter = narrowDurationCache.get(key)
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'narrow' })
    narrowDurationCache.set(key, formatter)
  }
  return formatter.format(value)
}

// Compact duration rolled up to the largest whole unit ("30s", "2m", "1h", "1d").
export function formatUiNarrowDurationFromSeconds(seconds: number, intlLocale?: string): string {
  if (seconds < 60) {
    return formatUiNarrowDuration(seconds, 'second', intlLocale)
  }
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) {
    return formatUiNarrowDuration(minutes, 'minute', intlLocale)
  }
  const hours = Math.round(seconds / 3600)
  if (hours < 24) {
    return formatUiNarrowDuration(hours, 'hour', intlLocale)
  }
  return formatUiNarrowDuration(Math.round(seconds / 86400), 'day', intlLocale)
}

const compactAgeCache = new Map<string, Intl.RelativeTimeFormat>()

/** A list row's age: "now", "5m ago", "yesterday", "1w ago". */
export function formatUiCompactAge(at: number, now: number, intlLocale: string): string {
  const format = (value: number, unit: Intl.RelativeTimeFormatUnit): string => {
    // Only "now" and "yesterday" read better as words; an hour or week would say "last week".
    const numeric = unit === 'second' || unit === 'day' ? 'auto' : 'always'
    const key = `${intlLocale}\0${numeric}`
    let formatter = compactAgeCache.get(key)
    if (!formatter) {
      formatter = new Intl.RelativeTimeFormat(intlLocale, { numeric, style: 'narrow' })
      compactAgeCache.set(key, formatter)
    }
    return formatter.format(value === 0 ? 0 : -value, unit)
  }
  const minutes = Math.floor((now - at) / 60_000)
  if (minutes < 1) {
    return format(0, 'second')
  }
  if (minutes < 60) {
    return format(minutes, 'minute')
  }
  const hours = Math.floor(minutes / 60)
  if (hours < 24) {
    return format(hours, 'hour')
  }
  const days = Math.floor(hours / 24)
  if (days < 7) {
    return format(days, 'day')
  }
  if (days < 30) {
    return format(Math.floor(days / 7), 'week')
  }
  return days < 365
    ? format(Math.floor(days / 30), 'month')
    : format(Math.floor(days / 365), 'year')
}
