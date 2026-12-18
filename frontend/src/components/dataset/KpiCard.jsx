import { FiArrowUpRight, FiArrowDownRight, FiDollarSign, FiHash, FiMinus, FiPercent } from 'react-icons/fi'
import { formatCell, formatChange, formatPoints, formatValue } from '../../utils/format'
import { InfoButton, InfoText, useInfoNote } from './InfoNote'

const FORMAT_ICON = { currency: FiDollarSign, percent: FiPercent }

const KpiCard = ({ kpi, index = 0, currency = null, filterNote = null }) => {
  const info = useInfoNote()
  const trend = kpi.trend
  // Percent KPIs carry the change in percentage points ("+1.0 pts"); show that rather than the relative %.
  const points = Number.isFinite(trend?.change_points) ? trend.change_points : null
  const change = points ?? trend?.change_pct
  const TrendIcon = change > 0 ? FiArrowUpRight : change < 0 ? FiArrowDownRight : FiMinus
  const FormatIcon = FORMAT_ICON[kpi.format] || FiHash
  const period = (p) => formatCell(p, trend?.grain || null)

  return (
    <div style={{ animationDelay: `${index * 50}ms` }} className="group relative flex animate-rise flex-col motion-reduce:animate-none rounded-2xl border border-line bg-white p-4 shadow-card sm:p-5 transition-shadow hover:shadow-float">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="hidden h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand sm:flex">
            <FormatIcon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <p className="line-clamp-2 text-[13px] font-medium leading-snug text-gray-500 sm:truncate" title={kpi.label}>{kpi.label}</p>
        </div>
        <div className="-mr-1.5 -mt-1 flex-shrink-0">
          <InfoButton {...info} />
        </div>
      </div>
      <InfoText {...info} text={kpi.description} />
      <p className="num mt-3 truncate text-[24px] sm:mt-4 sm:text-[30px] font-bold leading-none text-text">
        {kpi.error ? '—' : formatValue(kpi.value, kpi.format, { currency })}
      </p>
      {kpi.error && <p className="mt-1 text-[11px] text-gray-400">{kpi.error}</p>}
      {change !== null && change !== undefined && (
        // The change stays on one line; the period label wraps (onto its own line when it doesn't fit), never cut off.
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-line pt-3 text-xs text-gray-600">
          <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-sunken px-2 py-0.5 font-semibold text-gray-800">
            <TrendIcon className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
            <span className="tabular-nums">{points !== null ? formatPoints(points) : formatChange(change)}</span>
          </span>
          <span className="min-w-0 break-words text-gray-400">
            {period(trend.period)} vs {period(trend.previous_period)}
          </span>
        </p>
      )}
      {filterNote && <p className="mt-2 text-[11px] text-gray-400">{filterNote}</p>}
    </div>
  )
}

export default KpiCard
