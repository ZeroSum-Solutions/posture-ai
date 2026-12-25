/** Shared validation for client record fields, used by the API and the form. */

export const MIN_DATE_OF_BIRTH = '1900-01-01'

/** A real calendar date in YYYY-MM-DD form, between 1900 and `latest` inclusive. */
export function isValidDateOfBirth(value: string, latest: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) return false
  return value >= MIN_DATE_OF_BIRTH && value <= latest
}

/** Server bound: UTC tomorrow, so a caller ahead of UTC is not refused their own today. */
export function latestDateOfBirthOnServer(now = Date.now()): string {
  return new Date(now + 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

/** Today in the runtime's local time zone, for the browser form. */
export function localToday(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** Exactly what `Date.prototype.toISOString` produces, so 'infinity' and loose dates are refused. */
export function isIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const parsed = new Date(value)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString() === value
}

export function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Any value Postgres accepts in a hyphenated uuid column, whatever its version bits. */
export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}
