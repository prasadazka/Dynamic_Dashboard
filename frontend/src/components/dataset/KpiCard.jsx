import { FiArrowUpRight, FiArrowDownRight, FiMinus } from 'react-icons/fi'
import { formatCell, formatChange, formatValue } from '../../utils/format'

const KpiCard = ({ kpi, filtersActive = false }) => {
  const trend = kpi.trend
  const change = trend?.change_pct
  const TrendIcon = change > 0 ? FiArrowUpRight : change < 0 ? FiArrowDownRight : FiMinus

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4" title={`How is this calculated? ${kpi.description}`}>
      <p className="text-xs font-medium text-gray-500 truncate">{kpi.label}</p>
      <p className="mt-1 text-2xl font-bold text-gray-900 tabular-nums truncate">
        {kpi.error ? '—' : formatValue(kpi.value, kpi.format)}
      </p>
      {kpi.error && <p className="text-[11px] text-gray-400">{kpi.error}</p>}
      {change !== null && change !== undefined && (
        <p className="mt-1 flex items-center gap-1 text-xs text-gray-600">
          <TrendIcon className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="font-semibold tabular-nums">{formatChange(change)}</span>
          <span className="text-gray-400 truncate">
            {formatCell(trend.period)} vs {formatCell(trend.previous_period)}
          </span>
        </p>
      )}
      {filtersActive && !kpi.filtered && <p className="mt-1 text-[11px] text-gray-400">Not affected by the current filters</p>}
    </div>
  )
}

export default KpiCard
