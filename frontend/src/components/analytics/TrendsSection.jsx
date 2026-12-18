import { memo, useId } from 'react'
import { ResponsiveContainer, AreaChart, Area, BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid, ReferenceDot, Tooltip } from 'recharts'
import { FiArrowDownRight, FiArrowUpRight, FiClock, FiMinus, FiTrendingDown, FiTrendingUp } from 'react-icons/fi'
import { formatValue } from '../../utils/format'
import { ChartTooltip } from '../dataset/ChartCard'
import { Card, EmptyNote, MUTED_COLOR, Section, TONE_TEXT, direction, measureValue, pct, period, periodRange, signedChange, tone } from './common'

const GRID = '#ebe8f5'
const AXIS = '#766f98'
const AVG_COLOR = '#a39cc4'

// Coloured by whether the change is good news for this measure (a rise in defects is red).
const ChangeStat = ({ label, change, grain, measure }) => {
  if (!change || typeof change.pct !== 'number') return null
  const dir = direction(change.pct)
  const Icon = dir === 'up' ? FiArrowUpRight : dir === 'down' ? FiArrowDownRight : FiMinus
  const color = TONE_TEXT[tone(change.pct, measure)]
  const points = typeof change.to === 'number' && typeof change.from === 'number' ? change.to - change.from : null
  return (
    <li className="rounded-xl border border-line bg-white px-3.5 py-3 min-w-0">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{label}</p>
      <p className={`flex items-center gap-1 text-sm font-semibold tabular-nums ${color}`}>
        <Icon className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
        <span className="whitespace-nowrap">
          {signedChange(measure, change.pct, points)} <span className="font-normal">{dir}</span>
        </span>
      </p>
      <p className="text-[11px] text-gray-500 break-words">
        {periodRange(change.from_period, change.to_period, grain)}
      </p>
    </li>
  )
}

const PointStat = ({ label, point, measure, grain, Icon, iconClass }) => {
  if (!point || point.period == null) return null
  return (
    <li className="rounded-xl border border-line bg-white px-3.5 py-3 min-w-0">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{label}</p>
      <p className="flex items-center gap-1.5 text-sm font-semibold text-gray-900 tabular-nums">
        {Icon && <Icon className={`h-4 w-4 flex-shrink-0 ${iconClass}`} aria-hidden="true" />}
        <span className="truncate">{measureValue(point.value, measure)}</span>
      </p>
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
    <div className="mt-4 border-t border-line pt-4">
      <h4 className="text-[13px] font-semibold text-text">Seasonality by {unit}</h4>
      <p className="text-[11px] text-gray-500">
        Peak: <span className="font-medium text-gray-700">{season.peak}</span>, {pct(season.lift_pct)} above the average {season.by === 'weekday' ? 'day' : 'month'}
      </p>
      <div className="h-20 mt-1" role="img" aria-label={`${measure.label} by ${unit}: highest on ${season.peak}`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={values} margin={{ top: 4, right: 0, left: 0, bottom: 0 }} barCategoryGap="15%">
            <XAxis dataKey="bucket" tick={{ fontSize: 10, fill: AXIS }} tickLine={false} axisLine={false} interval={0} />
            <Tooltip
              content={<ChartTooltip formatName={() => measure.label} formatLabel={String} formatVal={(v) => measureValue(v, measure)} />}
              cursor={{ fill: '#f3f1fa' }}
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

const PILL = { good: 'bg-emerald-50 text-emerald-800', bad: 'bg-red-50 text-red-800', neutral: 'bg-sunken text-gray-700' }

const TrendCard = ({ trend, accent }) => {
  const { measure = {}, grain, points = [] } = trend
  const gradId = `trend-fill-${useId().replace(/:/g, '')}`
  const lastIndex = points.length - 1
  const fmtX = (v) => period(v, grain)
  const hasAvg = points.some((p) => typeof p.avg === 'number')
  const integers = points.every((p) => p.value == null || Number.isInteger(p.value))
  const latest = points[lastIndex]
  // The headline number is the last complete period (the incomplete one is drawn hollow).
  const headline = trend.partial_last && lastIndex > 0 ? points[lastIndex - 1] : latest
  const change = trend.change && typeof trend.change.pct === 'number' ? trend.change : null
  const dir = change ? direction(change.pct) : null
  const ChangeIcon = dir === 'up' ? FiArrowUpRight : dir === 'down' ? FiArrowDownRight : FiMinus
  const pointOf = (p) => (p && p.period != null ? points.find((x) => x.period === p.period) : null)
  const best = pointOf(trend.best)
  const worst = pointOf(trend.worst)

  return (
    <Card className="flex flex-col !p-0 overflow-hidden">
      <div className="flex items-start justify-between gap-3 px-5 pt-5">
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-semibold tracking-tight text-text">{measure.label}</h3>
          {trend.description && <p className="mt-0.5 line-clamp-2 text-[12px] text-gray-500">{trend.description}</p>}
        </div>
        {change && (
          <span
            className={`inline-flex flex-shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ${PILL[tone(change.pct, measure)]}`}
          >
            <ChangeIcon className="h-3.5 w-3.5" aria-hidden="true" />
            {signedChange(measure, change.pct, typeof change.to === 'number' && typeof change.from === 'number' ? change.to - change.from : null)}
            <span className="sr-only"> {dir} vs previous period</span>
          </span>
        )}
      </div>

      {headline && headline.value != null && (
        <div className="mt-3 px-5">
          <p className="num text-[28px] font-bold leading-none text-text">{measureValue(headline.value, measure)}</p>
          <p className="mt-1.5 text-[12px] text-gray-500">
            {period(headline.period, grain)}
            {change && <span> · vs previous period</span>}
          </p>
        </div>
      )}

      {points.length > 1 ? (
        <div
          className="mt-3 h-60 px-2"
          role="img"
          aria-label={`${measure.label} by ${grain || 'period'} from ${fmtX(points[0]?.period)} to ${fmtX(latest?.period)}`}
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={points} margin={{ top: 12, right: 14, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={accent} stopOpacity={0.22} />
                  <stop offset="100%" stopColor={accent} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke={GRID} strokeDasharray="3 4" vertical={false} />
              <XAxis
                dataKey="period"
                tickFormatter={fmtX}
                tick={{ fontSize: 11, fill: AXIS }}
                tickLine={false}
                axisLine={{ stroke: '#e2def0' }}
                interval="preserveStartEnd"
                minTickGap={24}
                padding={{ left: 6, right: 6 }}
              />
              <YAxis
                tickFormatter={(v) => formatValue(v, measure.format, { short: true, currency: measure.currency })}
                allowDecimals={!integers}
                tick={{ fontSize: 11, fill: AXIS }}
                tickLine={false}
                axisLine={false}
                width={56}
              />
              <Tooltip
                cursor={{ stroke: accent, strokeOpacity: 0.35, strokeDasharray: '3 3' }}
                content={
                  <ChartTooltip
                    formatName={(n) => n}
                    formatVal={(v) => measureValue(v, measure)}
                    formatLabel={(l) => {
                      const i = points.findIndex((p) => p.period === l)
                      return `${fmtX(l)}${trend.partial_last && i === lastIndex ? ' (incomplete)' : ''}`
                    }}
                  />
                }
              />
              <Area
                type="monotone"
                dataKey="value"
                name={measure.label}
                stroke={accent}
                strokeWidth={2.25}
                fill={`url(#${gradId})`}
                dot={makeDot(lastIndex, trend.partial_last, accent, points.length <= 24)}
                activeDot={{ r: 5, stroke: '#ffffff', strokeWidth: 2, fill: accent }}
                connectNulls
                isAnimationActive={false}
              />
              {hasAvg && (
                <Area
                  type="monotone"
                  dataKey="avg"
                  name="3-period average"
                  stroke={AVG_COLOR}
                  strokeWidth={1.5}
                  strokeDasharray="5 4"
                  fill="none"
                  dot={false}
                  activeDot={false}
                  connectNulls
                  isAnimationActive={false}
                />
              )}
              {best && <ReferenceDot x={best.period} y={best.value} r={5} fill="#16a34a" stroke="#fff" strokeWidth={2} ifOverflow="extendDomain" />}
              {worst && worst !== best && <ReferenceDot x={worst.period} y={worst.value} r={5} fill="#dc2626" stroke="#fff" strokeWidth={2} ifOverflow="extendDomain" />}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="px-5 py-10 text-center text-sm text-gray-500">Not enough periods to draw a trend.</p>
      )}

      {points.length > 1 && (
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 text-[11px] text-gray-600" aria-hidden="true">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-4 border-t-2" style={{ borderColor: accent }} /> {measure.label}
          </span>
          {hasAvg && (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-4 border-t-2 border-dashed" style={{ borderColor: AVG_COLOR }} /> 3-period average
            </span>
          )}
          {best && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-600" /> Best
            </span>
          )}
          {worst && worst !== best && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-red-600" /> Worst
            </span>
          )}
        </p>
      )}

      {trend.partial_last && latest && (
        <p className="mx-5 mt-3 flex items-start gap-1.5 rounded-lg bg-amber-50 px-2.5 py-2 text-[11px] text-amber-800">
          <FiClock className="mt-px h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
          The last period ({fmtX(latest.period)}) is incomplete (drawn hollow), so it&apos;s left out of the changes, best and worst.
        </p>
      )}

      <div className="mt-4 border-t border-line bg-canvas/60 px-5 py-4">
        <ul className="grid grid-cols-2 gap-2.5">
          <ChangeStat label="vs previous period" change={trend.change} grain={grain} measure={measure} />
          <ChangeStat label="Over the whole range" change={trend.overall} grain={grain} measure={measure} />
          <PointStat label="Best period" point={trend.best} measure={measure} grain={grain} Icon={FiTrendingUp} iconClass="text-emerald-600" />
          <PointStat label="Worst period" point={trend.worst} measure={measure} grain={grain} Icon={FiTrendingDown} iconClass="text-red-600" />
        </ul>
        <Seasonality season={trend.seasonality} measure={measure} accent={accent} />
      </div>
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
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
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

export default memo(TrendsSection)
