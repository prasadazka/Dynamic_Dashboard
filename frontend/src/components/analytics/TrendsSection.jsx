import { ResponsiveContainer, LineChart, Line, BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts'
import { FiArrowDownRight, FiArrowUpRight, FiClock, FiMinus } from 'react-icons/fi'
import { formatValue } from '../../utils/format'
import { Card, EmptyNote, MUTED_COLOR, Section, TONE_TEXT, direction, measureValue, pct, period, periodRange, signedChange, tone } from './common'

const GRID = '#eef0f3'
const AXIS = '#6b7280'
const AVG_COLOR = '#6b7280'

// Coloured by whether the change is good news for this measure (a rise in defects is red).
const ChangeStat = ({ label, change, grain, measure }) => {
  if (!change || typeof change.pct !== 'number') return null
  const dir = direction(change.pct)
  const Icon = dir === 'up' ? FiArrowUpRight : dir === 'down' ? FiArrowDownRight : FiMinus
  const color = TONE_TEXT[tone(change.pct, measure)]
  const points = typeof change.to === 'number' && typeof change.from === 'number' ? change.to - change.from : null
  return (
    <li className="rounded-xl bg-gray-50 px-3 py-2 min-w-0">
      <p className="text-[11px] font-medium text-gray-500">{label}</p>
      <p className={`flex items-center gap-1 text-sm font-semibold tabular-nums ${color}`}>
        <Icon className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
        <span className="whitespace-nowrap">
          {signedChange(measure, change.pct, points)} <span className="font-normal">{dir}</span>
        </span>
      </p>
      <p className="text-[11px] text-gray-500 truncate" title={periodRange(change.from_period, change.to_period, grain)}>
        {periodRange(change.from_period, change.to_period, grain)}
      </p>
    </li>
  )
}

const PointStat = ({ label, point, measure, grain }) => {
  if (!point || point.period == null) return null
  return (
    <li className="rounded-xl bg-gray-50 px-3 py-2 min-w-0">
      <p className="text-[11px] font-medium text-gray-500">{label}</p>
      <p className="text-sm font-semibold text-gray-900 tabular-nums truncate">{measureValue(point.value, measure)}</p>
      <p className="text-[11px] text-gray-500 truncate">{period(point.period, grain)}</p>
    </li>
  )
}

const Seasonality = ({ season, measure, accent }) => {
  const values = season?.values || []
  if (values.length < 2) return null
  const max = Math.max(...values.map((v) => (typeof v.value === 'number' ? v.value : -Infinity)))
  const unit = season.by === 'weekday' ? 'day of the week' : 'month of the year'
  return (
    <div className="mt-3 border-t border-gray-100 pt-3">
      <h4 className="text-xs font-semibold text-gray-700">Seasonality by {unit}</h4>
      <p className="text-[11px] text-gray-500">
        Peak: <span className="font-medium text-gray-700">{season.peak}</span>, {pct(season.lift_pct)} above the average {season.by === 'weekday' ? 'day' : 'month'}
      </p>
      <div className="h-20 mt-1" role="img" aria-label={`${measure.label} by ${unit}: highest on ${season.peak}`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={values} margin={{ top: 4, right: 0, left: 0, bottom: 0 }} barCategoryGap="15%">
            <XAxis dataKey="bucket" tick={{ fontSize: 10, fill: AXIS }} tickLine={false} axisLine={false} interval={0} />
            <Tooltip
              formatter={(v) => [measureValue(v, measure), measure.label]}
              contentStyle={{ fontSize: 12, borderRadius: 8 }}
              cursor={{ fill: '#f3f4f6' }}
            />
            <Bar dataKey="value" radius={[3, 3, 0, 0]} isAnimationActive={false}>
              {values.map((v, i) => (
                <Cell key={`${i}-${v.bucket}`} fill={v.value === max ? accent : MUTED_COLOR} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

// The last point drawn hollow when its period isn't complete yet.
const makeDot = (lastIndex, partial, accent, showAll) => {
  const Dot = ({ cx, cy, index }) => {
    if (cx == null || cy == null) return <g key={index} />
    if (partial && index === lastIndex) {
      return <circle key={index} cx={cx} cy={cy} r={4} fill="#ffffff" stroke={accent} strokeWidth={2} strokeDasharray="2 2" />
    }
    return showAll ? <circle key={index} cx={cx} cy={cy} r={3} fill={accent} /> : <g key={index} />
  }
  return Dot
}

const TrendCard = ({ trend, accent }) => {
  const { measure = {}, grain, points = [] } = trend
  const lastIndex = points.length - 1
  const fmtX = (v) => period(v, grain)
  const hasAvg = points.some((p) => typeof p.avg === 'number')
  const integers = points.every((p) => p.value == null || Number.isInteger(p.value))
  const latest = points[lastIndex]
  return (
    <Card className="flex flex-col">
      <h3 className="text-sm font-semibold text-gray-900">{measure.label}</h3>
      {trend.description && <p className="text-[11px] text-gray-500">{trend.description}</p>}

      {points.length > 1 ? (
        <div
          className="h-56 mt-2"
          role="img"
          aria-label={`${measure.label} by ${grain || 'period'} from ${fmtX(points[0]?.period)} to ${fmtX(latest?.period)}`}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={points} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis
                dataKey="period"
                tickFormatter={fmtX}
                tick={{ fontSize: 11, fill: AXIS }}
                tickLine={false}
                axisLine={{ stroke: '#e5e7eb' }}
                interval="preserveStartEnd"
                minTickGap={16}
              />
              <YAxis
                tickFormatter={(v) => formatValue(v, measure.format, { short: true, currency: measure.currency })}
                allowDecimals={!integers}
                tick={{ fontSize: 11, fill: AXIS }}
                tickLine={false}
                axisLine={false}
                width={60}
              />
              <Tooltip
                formatter={(v, name) => [measureValue(v, measure), name]}
                labelFormatter={(l) => {
                  const i = points.findIndex((p) => p.period === l)
                  return `${fmtX(l)}${trend.partial_last && i === lastIndex ? ' (incomplete)' : ''}`
                }}
                contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: '#e5e7eb' }}
              />
              <Line
                type="monotone"
                dataKey="value"
                name={measure.label}
                stroke={accent}
                strokeWidth={2}
                dot={makeDot(lastIndex, trend.partial_last, accent, points.length <= 24)}
                activeDot={{ r: 5, stroke: '#ffffff', strokeWidth: 2 }}
                connectNulls
                isAnimationActive={false}
              />
              {hasAvg && (
                <Line
                  type="monotone"
                  dataKey="avg"
                  name="3-period average"
                  stroke={AVG_COLOR}
                  strokeWidth={1.5}
                  strokeDasharray="5 4"
                  dot={false}
                  activeDot={false}
                  connectNulls
                  isAnimationActive={false}
                />
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="text-sm text-gray-500 py-10 text-center">Not enough periods to draw a trend.</p>
      )}

      {points.length > 1 && (
        <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-600" aria-hidden="true">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-4 border-t-2" style={{ borderColor: accent }} /> {measure.label}
          </span>
          {hasAvg && (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-4 border-t-2 border-dashed" style={{ borderColor: AVG_COLOR }} /> 3-period moving average
            </span>
          )}
        </p>
      )}

      {trend.partial_last && latest && (
        <p className="mt-2 flex items-start gap-1.5 text-[11px] text-amber-800 bg-amber-50 rounded-md px-2 py-1.5">
          <FiClock className="w-3.5 h-3.5 mt-px flex-shrink-0" aria-hidden="true" />
          The last period ({fmtX(latest.period)}) is incomplete (drawn hollow), so it&apos;s left out of the changes, best and worst.
        </p>
      )}

      <ul className="mt-3 grid grid-cols-2 gap-2">
        <ChangeStat label="vs previous period" change={trend.change} grain={grain} measure={measure} />
        <ChangeStat label="Over the whole range" change={trend.overall} grain={grain} measure={measure} />
        <PointStat label="Best period" point={trend.best} measure={measure} grain={grain} />
        <PointStat label="Worst period" point={trend.worst} measure={measure} grain={grain} />
      </ul>

      <Seasonality season={trend.seasonality} measure={measure} accent={accent} />
    </Card>
  )
}

const TrendsSection = ({ analytics, accent }) => {
  const trends = analytics.trends || []
  const dateLabel = analytics.date_column?.label
  return (
    <Section
      id="trends"
      title="Trends"
      subtitle={trends.length && dateLabel ? `Over time, by ${dateLabel.toLowerCase()}` : null}
    >
      {trends.length ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {trends.map((t, i) => (
            <TrendCard key={`${i}-${t.measure?.label}`} trend={t} accent={accent} />
          ))}
        </div>
      ) : (
        <EmptyNote>
          {analytics.date_column ? 'Not enough dated data to show trends.' : 'No date column, so there are no trends.'}
        </EmptyNote>
      )}
    </Section>
  )
}

export default TrendsSection
