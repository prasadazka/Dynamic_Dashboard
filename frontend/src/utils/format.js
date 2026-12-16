// Number and date formatting for dashboard values.
// `format` comes from the backend: number | currency | percent | duration.

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const DATE_RE = /^\d{4}-\d{2}-\d{2}/

export function formatValue(value, format = 'number', { short = false } = {}) {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value !== 'number') return formatCell(value)
  const abs = Math.abs(value)
  if (format === 'percent') {
    return `${value.toLocaleString('en-US', { maximumFractionDigits: 1 })}%`
  }
  if (format === 'currency') {
    if (short || abs >= 1e6) return `$${compact.format(value)}`
    return value.toLocaleString('en-US', {
      style: 'currency',
      currency: 'USD',
      maximumFractionDigits: abs >= 1000 ? 0 : 2,
    })
  }
  if (format === 'duration') {
    return value.toLocaleString('en-US', { maximumFractionDigits: 1 })
  }
  if (short || abs >= 1e6) return compact.format(value)
  return value.toLocaleString('en-US', { maximumFractionDigits: Number.isInteger(value) ? 0 : 2 })
}

export function formatDate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return value
  const date = new Date(`${value.slice(0, 10)}T00:00:00`)
  if (Number.isNaN(date.getTime())) return value
  const firstOfMonth = value.slice(8, 10) === '01'
  return date.toLocaleDateString('en-US', firstOfMonth
    ? { month: 'short', year: 'numeric' }
    : { month: 'short', day: 'numeric', year: 'numeric' })
}

export function formatCell(value) {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'number') return formatValue(value)
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  return formatDate(String(value))
}

export function formatChange(pct) {
  if (pct === null || pct === undefined) return null
  const sign = pct > 0 ? '+' : ''
  return `${sign}${pct.toLocaleString('en-US', { maximumFractionDigits: 1 })}%`
}

// "orders.total_amount" / "total_amount_month" -> "Total Amount Month"
export function prettyName(name) {
  if (!name) return ''
  const last = String(name).split('.').pop()
  return last.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}
