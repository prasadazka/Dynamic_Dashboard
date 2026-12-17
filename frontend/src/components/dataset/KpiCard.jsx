import { FiArrowUpRight, FiArrowDownRight, FiMinus } from 'react-icons/fi'
import { formatCell, formatChange, formatPoints, formatValue } from '../../utils/format'
import { InfoButton, InfoText, useInfoNote } from './InfoNote'

const KpiCard = ({ kpi, currency = null, filterNote = null }) => {
  const info = useInfoNote()
  const trend = kpi.trend
  // Percent KPIs carry the change in percentage points ("+1.0 pts"); show that rather than the relative %.
  const points = Number.isFinite(trend?.change_points) ? trend.change_points : null
  const change = points ?? trend?.change_pct
  const TrendIcon = change > 0 ? FiArrowUpRight : change < 0 ? FiArrowDownRight : FiMinus
  const period = (p) => formatCell(p, trend?.grain || null)

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
      <div className="flex items-start justify-between gap-1">
        <p className="text-xs font-medium text-gray-500 truncate pt-1">{kpi.label}</p>
        <div className="-mt-1 -mr-1 flex-shrink-0">
          <InfoButton {...info} />
        </div>
      </div>
      <InfoText {...info} text={kpi.description} />
      <p className="mt-1 text-2xl font-bold text-gray-900 tabular-nums truncate">
        {kpi.error ? '—' : formatValue(kpi.value, kpi.format, { currency })}
      </p>
      {kpi.error && <p className="text-[11px] text-gray-400">{kpi.error}</p>}
      {change !== null && change !== undefined && (
        // The change stays on one line; the period label wraps (onto its own line when it doesn't fit), never cut off.
        <p className="mt-1 flex flex-wrap items-center gap-x-1 text-xs text-gray-600">
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <TrendIcon className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="font-semibold tabular-nums">{points !== null ? formatPoints(points) : formatChange(change)}</span>
          </span>
          <span className="text-gray-400 min-w-0 break-words">
            {period(trend.period)} vs {period(trend.previous_period)}
          </span>
        </p>
      )}
      {filterNote && <p className="mt-1 text-[11px] text-gray-400">{filterNote}</p>}
    </div>
  )
}

export default KpiCard
