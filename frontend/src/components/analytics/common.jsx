// Formatting and layout helpers for the Analytics page.
// In the analytics response, percents (pct, share, diff_pct, lift_pct, top1, top3) are fractions.
import { formatChange, formatDate, formatPoints, formatValue } from '../../utils/format'

export const UP_COLOR = '#16a34a' // green-600
export const DOWN_COLOR = '#dc2626' // red-600
export const MUTED_COLOR = '#d3cde8' // soft lilac

const MINUS = '−'
const typographicMinus = (s) => (typeof s === 'string' ? s.replace(/^-/, MINUS) : s)
const isNum = (v) => typeof v === 'number' && Number.isFinite(v)

// 0.62 -> "62%"
export const pct = (fraction) => (isNum(fraction) ? formatValue(fraction * 100, 'percent') : '—')

// -0.18 -> "−18%", 0.097 -> "+9.7%"
export const signedPct = (fraction) => (isNum(fraction) ? typographicMinus(formatChange(fraction * 100)) : '—')

// A change of a percent measure in points, as the insights say it: 3.2 -> "+3.2 pts".
export const signedPoints = (points) => (isNum(points) ? typographicMinus(formatPoints(points)) : '—')

// A change of a measure: "+3.2 pts" for a percent measure (a - b in points), else relative ("−18%").
export const signedChange = (measure, fraction, points) => (measure?.format === 'percent' ? signedPoints(points) : signedPct(fraction))

// Good or bad news, as the insight cards judge it: measure.polarity is 1 when higher is better,
// -1 when lower is better (costs, defects), 0 when neither.
export function tone(n, measure) {
  const polarity = typeof measure?.polarity === 'number' ? measure.polarity : 1
  if (!isNum(n) || n === 0 || polarity === 0) return 'neutral'
  return n * polarity > 0 ? 'good' : 'bad'
}
export const TONE_TEXT = { good: 'text-emerald-700', bad: 'text-red-700', neutral: 'text-gray-700' }

// A measure value in its format ({format, currency} from the response).
export const measureValue = (value, measure, { short = false } = {}) =>
  formatValue(value, measure?.format || 'number', { currency: measure?.currency || null, short })

// A change in a measure, always with its sign: "+$1,200", "−$15,200".
export function signedValue(value, measure, opts) {
  if (!isNum(value)) return '—'
  const text = measureValue(Math.abs(value), measure, opts)
  if (text === measureValue(0, measure, opts)) return text
  return `${value > 0 ? '+' : MINUS}${text}`
}

// "up" / "down" / "no change", so that meaning never depends on colour alone.
export const direction = (n) => (!isNum(n) || n === 0 ? 'no change' : n > 0 ? 'up' : 'down')

export const period = (value, grain) => (value ? formatDate(String(value), grain || null) : '—')

// "Oct → Nov 2024" (the shared year said once), "Dec 2023 → Jan 2024", "Q1 → Q2 2024".
export function periodRange(from, to, grain) {
  const a = period(from, grain)
  const b = period(to, grain)
  const year = / (\d{4})$/.exec(b)?.[1]
  const shared = year && a.endsWith(` ${year}`) && a !== b
  return `${shared ? a.slice(0, -5).replace(/,$/, '') : a} → ${b}`
}

// Section of the page: a heading (h2) with an optional badge on the right.
export const Section = ({ id, title, subtitle, extra, children }) => (
  <section aria-labelledby={`${id}-title`} id={id} className="scroll-mt-32 space-y-5">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 id={`${id}-title`} tabIndex={-1} className="text-xl font-bold tracking-tight text-text focus:outline-none md:text-2xl">
          {title}
        </h2>
        {subtitle && <p className="mt-1 text-sm text-gray-500">{subtitle}</p>}
      </div>
      {extra}
    </div>
    {children}
  </section>
)

export const Card = ({ className = '', children, ...rest }) => (
  <div className={`rounded-2xl border border-line bg-white p-5 shadow-card ${className}`} {...rest}>
    {children}
  </div>
)

// A short grey note in place of an empty section or block.
export const EmptyNote = ({ children }) => (
  <p className="rounded-2xl border border-dashed border-line-2 bg-white/70 px-5 py-8 text-center text-sm text-gray-500">{children}</p>
)
