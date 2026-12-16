import { useState } from 'react'
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts'
import { FiInfo, FiGrid, FiBarChart2 } from 'react-icons/fi'
import { formatCell, formatDate, formatValue, prettyName } from '../../utils/format'

// Validated categorical palette (dataviz reference instance), assigned in fixed order.
export const SERIES_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647']
const GRID = '#eef0f3'
const AXIS = '#6b7280'
const SURFACE = '#ffffff'

const colorFor = (series, index, accent) => (series.length === 1 ? accent : SERIES_COLORS[index % SERIES_COLORS.length])

const truncate = (s, n = 14) => (typeof s === 'string' && s.length > n ? `${s.slice(0, n - 1)}…` : s)

// `measures`: columns formatted with `format` (currency, percent...); other cells get plain formatting.
export function DataTable({ columns, rows, format = null, measures = [] }) {
  if (!rows?.length) return <p className="text-sm text-gray-500 py-6 text-center">No rows.</p>
  return (
    <div className="overflow-auto max-h-72">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-gray-50">
          <tr>
            {columns.map((c) => (
              <th key={c} className="text-left font-semibold text-gray-600 px-2 py-1.5 border-b border-gray-200">
                {prettyName(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-gray-100 last:border-0">
              {columns.map((c, j) => {
                const v = Array.isArray(row) ? row[j] : row[c]
                return (
                  <td key={c} className={`px-2 py-1.5 text-gray-800 ${typeof v === 'number' ? 'text-right tabular-nums' : ''}`}>
                    {typeof v === 'number' && format && measures.includes(c) ? formatValue(v, format) : formatCell(v)}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// Renders the chart shapes the backend returns: {type, x, series, rows, format}.
export function ChartBody({ chart, accent, height = 260 }) {
  const { type, x, series = [], rows = [], format } = chart
  if (!rows.length) return <p className="text-sm text-gray-500 py-10 text-center">No data for this selection.</p>
  if (type === 'table') return <DataTable columns={chart.columns || [x, ...series]} rows={rows} format={format} measures={series} />

  const valueTick = (v) => formatValue(v, format, { short: true })
  const tooltip = (
    <Tooltip
      formatter={(v, name) => [formatValue(v, format), prettyName(name)]}
      labelFormatter={(l) => formatCell(l)}
      contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: '#e5e7eb' }}
      cursor={{ fill: '#f3f4f6', stroke: '#d1d5db' }}
    />
  )
  const legend = series.length > 1 ? <Legend formatter={(name) => <span className="text-xs text-gray-700">{prettyName(name)}</span>} /> : null

  if (type === 'pie') {
    const measure = series[0]
    return (
      <ResponsiveContainer width="100%" height={height}>
        <PieChart>
          <Pie data={rows} dataKey={measure} nameKey={x} innerRadius="55%" outerRadius="85%" stroke={SURFACE} strokeWidth={2} isAnimationActive={false}>
            {rows.map((_, i) => (
              <Cell key={i} fill={SERIES_COLORS[i % SERIES_COLORS.length]} />
            ))}
          </Pie>
          <Tooltip formatter={(v, name) => [formatValue(v, format), formatCell(name)]} contentStyle={{ fontSize: 12, borderRadius: 8 }} />
          <Legend formatter={(name) => <span className="text-xs text-gray-700">{truncate(formatCell(name), 22)}</span>} />
        </PieChart>
      </ResponsiveContainer>
    )
  }

  const xAxis = (
    <XAxis
      dataKey={x}
      tickFormatter={(v) => truncate(formatDate(v))}
      tick={{ fontSize: 11, fill: AXIS }}
      tickLine={false}
      axisLine={{ stroke: '#e5e7eb' }}
      interval="preserveStartEnd"
      minTickGap={12}
    />
  )
  const yAxis = <YAxis tickFormatter={valueTick} tick={{ fontSize: 11, fill: AXIS }} tickLine={false} axisLine={false} width={56} />

  if (type === 'line') {
    return (
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          {xAxis}
          {yAxis}
          {tooltip}
          {legend}
          {series.map((s, i) => (
            <Line key={s} type="monotone" dataKey={s} stroke={colorFor(series, i, accent)} strokeWidth={2} dot={rows.length <= 24 ? { r: 3 } : false} activeDot={{ r: 5, stroke: SURFACE, strokeWidth: 2 }} connectNulls isAnimationActive={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    )
  }

  const stacked = type === 'stacked_bar'
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }} barCategoryGap="20%">
        <CartesianGrid stroke={GRID} vertical={false} />
        {xAxis}
        {yAxis}
        {tooltip}
        {legend}
        {series.map((s, i) => (
          <Bar
            key={s}
            dataKey={s}
            stackId={stacked ? 'stack' : undefined}
            fill={colorFor(series, i, accent)}
            stroke={SURFACE}
            strokeWidth={stacked ? 1 : 0}
            radius={!stacked || i === series.length - 1 ? [4, 4, 0, 0] : 0}
            maxBarSize={48}
            isAnimationActive={false}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  )
}

const ChartCard = ({ chart, accent, filtersActive = false }) => {
  const [showTable, setShowTable] = useState(false)
  const canToggle = chart.type !== 'table' && chart.rows?.length > 0
  const columns = chart.x ? [chart.x, ...(chart.series || [])] : chart.columns || []

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 flex flex-col">
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-gray-900 truncate">{chart.title}</h3>
          {filtersActive && !chart.filtered && <p className="text-[11px] text-gray-400">Not affected by the current filters</p>}
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          {canToggle && (
            <button
              type="button"
              onClick={() => setShowTable((v) => !v)}
              className="p-1.5 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100"
              aria-label={showTable ? 'Show chart' : 'Show table'}
              title={showTable ? 'Show chart' : 'Show table'}
            >
              {showTable ? <FiBarChart2 className="w-4 h-4" /> : <FiGrid className="w-4 h-4" />}
            </button>
          )}
          <span className="p-1.5 text-gray-400 cursor-help" title={`How is this calculated? ${chart.description}`}>
            <FiInfo className="w-4 h-4" aria-label={`How is this calculated? ${chart.description}`} />
          </span>
        </div>
      </div>
      {chart.error ? (
        <p className="text-sm text-gray-500 py-10 text-center">{chart.error}</p>
      ) : showTable ? (
        <DataTable columns={columns} rows={chart.rows} format={chart.format} measures={chart.series || []} />
      ) : (
        <ChartBody chart={chart} accent={accent} />
      )}
    </div>
  )
}

export default ChartCard
