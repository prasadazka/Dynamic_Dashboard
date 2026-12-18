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
import { FiGrid, FiBarChart2 } from 'react-icons/fi'
import { chartGrain, formatCell, formatTableValue, formatValue, isPlainIntegerColumn, prettyName } from '../../utils/format'
import UiTooltip from '../ui/Tooltip'
import { InfoButton, InfoText, useInfoNote } from './InfoNote'

// Validated categorical palette (dataviz reference instance), assigned in fixed order. Never cycled:
// a 9th series is not drawn (see MAX_SERIES), and "Other" is always neutral grey.
export const SERIES_COLORS = ['#6a4fe0', '#f08a68', '#12a594', '#e5a50a', '#d6579b', '#3b82c4', '#7aa63a', '#c94f4f']
export const OTHER_COLOR = '#a39cc4'
const OTHER = 'Other'
const MAX_SERIES = SERIES_COLORS.length
const GRID = '#ebe8f5'
const AXIS = '#766f98'
const SURFACE = '#ffffff'

const truncate = (s, n = 14) => (typeof s === 'string' && s.length > n ? `${s.slice(0, n - 1)}…` : s)

// In execute.py, stacked bars and two-group lines are pivoted: `series` then holds values of the second
// group column ("North", "St. Louis", "Other"), not measure names. Measure names are SQL-safe aliases
// ([0-9A-Za-z_]+), and the query description names two groups ("..., by month of Date and Region").
export function isPivoted(chart) {
  if (typeof chart.pivoted === 'boolean') return chart.pivoted
  if (chart.series_by) return true
  if (chart.type === 'stacked_bar') return true
  if (chart.type !== 'line') return false
  const series = chart.series || []
  if (series.some((s) => s === OTHER || !/^[0-9A-Za-z_]+$/.test(String(s)))) return true
  const groups = (chart.description || '').split(', by ')[1]?.split(', where ')[0] || ''
  return groups.includes(' and ')
}

function seriesColors(series, accent, pivoted) {
  if (series.length === 1) return [accent]
  let next = 0
  return series.map((s) => (pivoted && s === OTHER ? OTHER_COLOR : SERIES_COLORS[next++] ?? OTHER_COLOR))
}

// x values: dates by grain, year/id-like integers without grouping, other values verbatim.
function xFormatter(x, rows, grain) {
  const plain = isPlainIntegerColumn(x, rows.map((r) => r?.[x]))
  return (v) => (typeof v === 'number' ? formatTableValue(v, { plainInteger: plain }) : formatCell(v, grain))
}

// `measures`: columns formatted with `formats[column]` when given (a table mixing revenue and units),
// otherwise with `format` (currency, percent...). `verbatim`: data values used as column names (pivoted
// series) whose headers are shown as-is. `grains`: {column: grain} for date columns.
// nowrap: cells on one line, the table scrolling sideways in its box (a preview of raw rows).
export function DataTable({ columns, rows, format = null, formats = null, currency = null, measures = [], verbatim = [], grains = {}, nowrap = false }) {
  if (!rows?.length) return <p className="text-sm text-gray-500 py-6 text-center">No rows.</p>
  const values = (c, j) => rows.map((row) => (Array.isArray(row) ? row[j] : row?.[c]))
  const plain = columns.map((c, j) => !measures.includes(c) && isPlainIntegerColumn(c, values(c, j)))
  // Measures line up on the right, header and cells alike; labels and id-like numbers stay on the left.
  const numeric = columns.map((c, j) => !plain[j] && values(c, j).some((v) => typeof v === 'number'))
  const wrap = nowrap ? ' whitespace-nowrap' : ''
  return (
    <div className="overflow-auto max-h-72">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-canvas">
          <tr>
            {columns.map((c, j) => (
              <th key={`${j}-${c}`} scope="col" className={`${numeric[j] ? 'text-right' : 'text-left'} text-[11px] font-semibold uppercase tracking-wide text-gray-500 px-3 py-2 border-b border-line-2${wrap}`}>
                {verbatim.includes(c) ? String(c) : prettyName(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-line last:border-0 hover:bg-canvas/70">
              {columns.map((c, j) => {
                const v = Array.isArray(row) ? row[j] : row?.[c]
                const fmt = formats?.[c] || format
                const isMeasure = typeof v === 'number' && fmt && measures.includes(c)
                return (
                  <td key={`${j}-${c}`} className={`px-3 py-2 text-gray-800${wrap} ${numeric[j] ? 'text-right tabular-nums' : typeof v === 'number' ? 'tabular-nums' : ''}`}>
                    {isMeasure
                      ? formatTableValue(v, { format: fmt, currency })
                      : typeof v === 'number'
                        ? formatTableValue(v, { plainInteger: plain[j] })
                        : formatCell(v, grains[c] || null)}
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

// Table view of a chart: x column, then the series (measures, or pivoted series keys shown verbatim).
export function ChartTable({ chart, currency = null }) {
  const pivoted = isPivoted(chart)
  const series = chart.series || []
  const columns = chart.type === 'table' ? chart.columns || [chart.x, ...series] : [chart.x, ...series]
  return (
    <DataTable
      columns={columns}
      rows={chart.rows}
      format={chart.format}
      formats={pivoted ? null : chart.formats}
      currency={currency}
      measures={series}
      verbatim={pivoted ? series : []}
      grains={chart.x ? { [chart.x]: chartGrain(chart) } : {}}
    />
  )
}

// Hover card for every chart: white panel, hairline border, a colour dot per series, values right-aligned.
export function ChartTooltip({ active, payload, label, showLabel = true, formatName, formatLabel, formatVal }) {
  if (!active || !payload?.length) return null
  return (
    <div className="min-w-[150px] max-w-[260px] rounded-xl border border-line-2 bg-white px-3.5 py-3 shadow-float">
      {showLabel && label !== undefined && label !== null && label !== '' && (
        <p className="mb-2 border-b border-line pb-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500">{formatLabel(label)}</p>
      )}
      <ul className="space-y-1.5">
        {payload.map((p, i) => (
          <li key={`${i}-${p.name}`} className="flex items-center justify-between gap-4 text-[13px]">
            <span className="flex min-w-0 items-center gap-2 text-gray-600">
              <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full" style={{ background: p.color || p.payload?.fill || p.fill || '#6a4fe0' }} aria-hidden="true" />
              <span className="truncate">{formatName(p.name)}</span>
            </span>
            <span className="font-semibold tabular-nums text-text">{formatVal(p.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// Renders the chart shapes the backend returns: {type, x, series, rows, format, x_grain?}.
export function ChartBody({ chart, accent, height = 260, currency = null }) {
  const { x, rows = [], format } = chart
  const allSeries = chart.series || []
  if (!rows.length) return <p className="text-sm text-gray-500 py-10 text-center">No data for this selection.</p>
  if (chart.type === 'table') return <ChartTable chart={chart} currency={currency} />

  const pivoted = isPivoted(chart)
  const series = allSeries.slice(0, MAX_SERIES)
  const dropped = allSeries.length - series.length
  const grain = chartGrain(chart)
  const label = (name) => (pivoted ? String(name) : prettyName(name))
  const formatX = xFormatter(x, rows, grain)
  const value = (v) => formatValue(v, format, { currency })

  // A pie needs a positive whole: negative slices or a total <= 0 fall back to bars.
  const pieValues = rows.map((r) => r[series[0]]).filter((v) => typeof v === 'number')
  const pieOk = pieValues.every((v) => v >= 0) && pieValues.reduce((a, b) => a + b, 0) > 0
  const type = chart.type === 'pie' && !pieOk ? 'bar' : chart.type

  const note = dropped > 0 && (
    <p className="text-[11px] text-gray-500 mt-1">
      Showing the first {MAX_SERIES} series; {dropped} more not shown.
    </p>
  )

  if (type === 'pie') {
    const measure = series[0]
    let next = 0
    const colors = rows.map((r) => (r[x] === OTHER ? OTHER_COLOR : SERIES_COLORS[next++] ?? OTHER_COLOR))
    return (
      <ResponsiveContainer width="100%" height={height}>
        <PieChart>
          <Pie data={rows} dataKey={measure} nameKey={x} innerRadius="55%" outerRadius="85%" stroke={SURFACE} strokeWidth={2} isAnimationActive={false}>
            {rows.map((r, i) => (
              <Cell key={`${i}-${r[x]}`} fill={colors[i]} />
            ))}
          </Pie>
          <Tooltip content={<ChartTooltip showLabel={false} formatName={(n) => formatX(n)} formatLabel={String} formatVal={value} />} />
          <Legend formatter={(name) => <span className="text-xs text-gray-700">{truncate(String(formatX(name)), 22)}</span>} />
        </PieChart>
      </ResponsiveContainer>
    )
  }

  const colors = seriesColors(series, accent, pivoted)
  const integers = rows.every((r) => series.every((s) => r[s] === null || r[s] === undefined || Number.isInteger(r[s])))
  const tooltip = (
    <Tooltip
      content={<ChartTooltip formatName={label} formatLabel={(l) => formatX(l)} formatVal={value} />}
      cursor={{ fill: '#f3f1fa', stroke: '#d3cde8' }}
    />
  )
  const legend = series.length > 1 ? <Legend formatter={(name) => <span className="text-xs text-gray-700">{label(name)}</span>} /> : null
  const xAxis = (
    <XAxis
      dataKey={x}
      tickFormatter={(v) => truncate(String(formatX(v)))}
      tick={{ fontSize: 11, fill: AXIS }}
      tickLine={false}
      axisLine={{ stroke: '#e2def0' }}
      interval="preserveStartEnd"
      minTickGap={12}
    />
  )
  const yAxis = (
    <YAxis
      tickFormatter={(v) => formatValue(v, format, { short: true, currency })}
      allowDecimals={!integers}
      tick={{ fontSize: 11, fill: AXIS }}
      tickLine={false}
      axisLine={false}
      width={60}
    />
  )

  if (type === 'line') {
    return (
      <>
        <ResponsiveContainer width="100%" height={height}>
          <LineChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            {xAxis}
            {yAxis}
            {tooltip}
            {legend}
            {series.map((s, i) => (
              <Line key={`${i}-${s}`} type="monotone" dataKey={s} name={s} stroke={colors[i]} strokeWidth={2} dot={rows.length <= 24 ? { r: 3 } : false} activeDot={{ r: 5, stroke: SURFACE, strokeWidth: 2 }} connectNulls isAnimationActive={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
        {note}
      </>
    )
  }

  const stacked = type === 'stacked_bar'
  return (
    <>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }} barCategoryGap="20%">
          <CartesianGrid stroke={GRID} vertical={false} />
          {xAxis}
          {yAxis}
          {tooltip}
          {legend}
          {series.map((s, i) => (
            <Bar
              key={`${i}-${s}`}
              dataKey={s}
              name={s}
              stackId={stacked ? 'stack' : undefined}
              fill={colors[i]}
              stroke={SURFACE}
              strokeWidth={stacked ? 1 : 0}
              radius={!stacked || i === series.length - 1 ? [4, 4, 0, 0] : 0}
              maxBarSize={48}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
      {note}
    </>
  )
}

// Shown under a chart or table the backend cut short (`truncated: true`).
export function TruncatedNote({ count }) {
  return <p className="mt-1 text-[11px] text-gray-400">Showing the first {count} rows only.</p>
}

const ChartCard = ({ chart, accent, currency = null, filterNote = null }) => {
  const [showTable, setShowTable] = useState(false)
  const info = useInfoNote()
  const canToggle = chart.type !== 'table' && chart.rows?.length > 0 && !chart.error

  return (
    <div className="flex flex-col rounded-2xl border border-line bg-white p-5 shadow-card transition-shadow hover:shadow-float">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug tracking-tight text-text" title={chart.title}>{chart.title}</h3>
          {filterNote && <p className="text-[11px] text-gray-400">{filterNote}</p>}
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          {canToggle && (
            <UiTooltip label={showTable ? 'Show chart' : 'Show table'} side="top">
            <button
              type="button"
              onClick={() => setShowTable((v) => !v)}
              className={`p-1.5 rounded-lg transition-colors hover:text-brand hover:bg-brand-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${showTable ? 'text-brand bg-brand-soft' : 'text-gray-400'}`}
              aria-label="Show as table"
              aria-pressed={showTable}
            >
              {showTable ? <FiBarChart2 className="w-4 h-4" aria-hidden="true" /> : <FiGrid className="w-4 h-4" aria-hidden="true" />}
            </button>
            </UiTooltip>
          )}
          <InfoButton {...info} />
        </div>
      </div>
      <InfoText {...info} text={chart.description} />
      <div className="mt-3 border-t border-line pt-3">
        {chart.error ? (
          <p className="text-sm text-gray-500 py-10 text-center">{chart.error}</p>
        ) : showTable ? (
          <ChartTable chart={chart} currency={currency} />
        ) : (
          <ChartBody chart={chart} accent={accent} currency={currency} />
        )}
        {chart.truncated && !chart.error && chart.rows?.length > 0 && <TruncatedNote count={chart.rows.length} />}
      </div>
    </div>
  )
}

export default ChartCard
