// Number and date formatting for dashboard values.
// `format` comes from the backend: number | currency | percent | duration.
// `currency` is an optional ISO 4217 code ("EUR"); without one, currency values get no symbol.

const LOCALE = 'en-US'
export const DATE_RE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+)?$/
const GRAINS = ['day', 'week', 'month', 'quarter', 'year']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// "-0", "-0%" and "-€0.00" (a tiny negative rounded away) read as zero.
const noNegZero = (s) => s.replace(/^-(?=[^1-9]*$)/, '')

const validCurrency = (code) => {
  if (typeof code !== 'string' || !/^[A-Za-z]{3}$/.test(code)) return null
  try {
    new Intl.NumberFormat(LOCALE, { style: 'currency', currency: code })
    return code.toUpperCase()
  } catch {
    return null
  }
}

// Digits: below 1 in magnitude use significant digits so 0.004 stays 0.004, not 0.
function digits(value, maxFraction) {
  const abs = Math.abs(value)
  if (abs > 0 && abs < 1) return { maximumSignificantDigits: 2 }
  return { maximumFractionDigits: maxFraction }
}

export function formatValue(value, format = 'number', { short = false, currency = null } = {}) {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value !== 'number') return formatCell(value)
  if (!Number.isFinite(value)) return '—'
  const abs = Math.abs(value)
  const compact = short || abs >= 1e6
  let text
  if (format === 'percent') {
    text = `${value.toLocaleString(LOCALE, digits(value, 1))}%`
  } else if (format === 'currency' && validCurrency(currency)) {
    const opts = { style: 'currency', currency: validCurrency(currency) }
    if (compact && abs >= 1000) Object.assign(opts, { notation: 'compact', maximumSignificantDigits: 3 })
    else if (abs > 0 && abs < 1) Object.assign(opts, { maximumSignificantDigits: 2 })
    else Object.assign(opts, abs >= 1000 ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    text = new Intl.NumberFormat(LOCALE, opts).format(value)
  } else if (compact && abs >= 1000) {
    text = new Intl.NumberFormat(LOCALE, { notation: 'compact', maximumSignificantDigits: 3 }).format(value)
  } else {
    // number, duration, and currency without a known code (no symbol)
    const maxFraction = format === 'duration' ? 1 : format === 'currency' && abs >= 1000 ? 0 : 2
    text = value.toLocaleString(LOCALE, digits(value, maxFraction))
  }
  return noNegZero(text)
}

// Parses "2024-03-25" or "2024-03-25T14:30:00" as a local date; null for invalid dates such as 2024-02-30.
export function parseDate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return null
  const [y, m, d] = [Number(value.slice(0, 4)), Number(value.slice(5, 7)), Number(value.slice(8, 10))]
  const time = value.length > 10 ? value.slice(11).split(':') : []
  const [hh = 0, mm = 0] = time.map(Number)
  const ss = Number(time[2] || 0)
  const date = new Date(y, m - 1, d, hh, mm, Math.floor(ss))
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null
  if (time.length && (hh > 23 || mm > 59 || ss >= 60 || [hh, mm].some(Number.isNaN))) return null
  return date
}

// grain: day | week | month | quarter | year. Without one, show the full date (and the time if it isn't midnight).
export function formatDate(value, grain = null) {
  const date = parseDate(value)
  if (!date) return value
  const y = date.getFullYear()
  const mon = MONTHS[date.getMonth()]
  if (grain === 'year') return String(y)
  if (grain === 'quarter') return `Q${Math.floor(date.getMonth() / 3) + 1} ${y}`
  if (grain === 'month') return `${mon} ${y}`
  const day = `${mon} ${date.getDate()}, ${y}`
  if (GRAINS.includes(grain) || (!date.getHours() && !date.getMinutes() && !date.getSeconds())) return day
  const pad = (n) => String(n).padStart(2, '0')
  return `${day}, ${pad(date.getHours())}:${pad(date.getMinutes())}${date.getSeconds() ? `:${pad(date.getSeconds())}` : ''}`
}

// The grain of a chart's x axis: chart.x_grain when the backend sends it, otherwise read from the
// backend's description of the query ("..., by month of Order Date"); null when unknown.
export function chartGrain(chart) {
  if (GRAINS.includes(chart?.x_grain)) return chart.x_grain
  const m = /, by (day|week|month|quarter|year) of /.exec(chart?.description || '')
  return m ? m[1] : null
}

// Year-like or id-like integer columns are shown without digit grouping (2024, not 2,024).
const ID_WORDS = new Set(['year', 'yr', 'id', 'code', 'no', 'number', 'num', 'zip', 'postcode'])
export function isPlainIntegerColumn(name, values = []) {
  const words = String(name ?? '')
    .split('.')
    .pop()
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
  if (words.some((w) => ID_WORDS.has(w) || /^(id|year)s?$/.test(w))) return true
  const nums = values.filter((v) => typeof v === 'number')
  return nums.length > 0 && nums.every((v) => Number.isInteger(v) && v >= 1900 && v <= 2100)
}

// Full precision for tables: never compact. plainInteger: no digit grouping for ids and years.
export function formatTableValue(value, { format = null, currency = null, plainInteger = false } = {}) {
  if (value === null || value === undefined) return '—'
  if (typeof value !== 'number') return formatCell(value)
  if (!Number.isFinite(value)) return '—'
  if (Number.isInteger(value) && plainInteger) return String(value)
  const abs = Math.abs(value)
  const full = abs > 0 && abs < 1 ? { maximumSignificantDigits: 6 } : { maximumFractionDigits: 6 }
  let text
  if (format === 'percent') text = `${value.toLocaleString(LOCALE, { maximumFractionDigits: 2 })}%`
  else if (format === 'currency' && validCurrency(currency)) {
    text = new Intl.NumberFormat(LOCALE, { style: 'currency', currency: validCurrency(currency) }).format(value)
  } else if (format === 'currency') {
    text = value.toLocaleString(LOCALE, { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })
  }
  else text = value.toLocaleString(LOCALE, full)
  return noNegZero(text)
}

export function formatCell(value, grain = null) {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'number') return formatTableValue(value)
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  return formatDate(String(value), grain)
}

export function formatChange(pct) {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return null
  const text = noNegZero(`${pct.toLocaleString(LOCALE, { maximumFractionDigits: 1 })}%`)
  return text !== '0%' && pct > 0 ? `+${text}` : text
}

// Change of a percent KPI in percentage points: 1 -> "+1.0 pts".
export function formatPoints(points) {
  if (points === null || points === undefined || !Number.isFinite(points)) return null
  const text = noNegZero(points.toLocaleString(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 }))
  return `${text !== '0.0' && points > 0 ? '+' : ''}${text} pts`
}

// Column refs only: "orders.total_amount" / "total_amount_month" -> "Total Amount Month".
// Not for data values (series keys, categories), which are shown verbatim.
export function prettyName(name) {
  if (name === null || name === undefined || name === '') return ''
  const s = String(name)
  const last = /^[\p{L}\p{N}_]+\.[\p{L}\p{N}_]+$/u.test(s) ? s.split('.').pop() : s
  return last.replace(/_/g, ' ').trim().replace(/(^|\s)(\p{L})/gu, (_, sep, c) => sep + c.toUpperCase())
}
