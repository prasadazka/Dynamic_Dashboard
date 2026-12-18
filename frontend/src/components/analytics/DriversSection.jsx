import { memo } from 'react'
import { ResponsiveContainer, BarChart, Bar, Cell, LabelList, ReferenceLine, XAxis, YAxis, Tooltip } from 'recharts'
import { FiArrowDownRight, FiArrowUpRight, FiBarChart2, FiMinus } from 'react-icons/fi'
import { Card, DOWN_COLOR, Section, TONE_TEXT, UP_COLOR, direction, measureValue, pct, period, periodRange, signedValue, tone } from './common'

const PILL = { good: 'bg-emerald-50 text-emerald-800', bad: 'bg-red-50 text-red-800', neutral: 'bg-sunken text-gray-700' }

const AXIS = '#766f98'
const truncate = (s, n = 16) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

// The signed change at the end of each bar: right of an increase, left of a decrease.
const makeLabel = (measure) => {
  const BarLabel = ({ x, y, width, height, value }) => {
    if (typeof value !== 'number') return null
    const left = Math.min(x, x + width)
    const right = Math.max(x, x + width)
    const up = value >= 0
    return (
      <text x={up ? right + 4 : left - 4} y={y + height / 2} dy="0.35em" textAnchor={up ? 'start' : 'end'} fontSize={11} fill="#3d3552">
        {signedValue(value, measure, { short: true })}
      </text>
    )
  }
  return BarLabel
}

const DriverTooltip = ({ active, payload, driver }) => {
  if (!active || !payload?.length) return null
  const item = payload[0].payload
  const { measure, grain } = driver
  return (
    <div className="min-w-[170px] space-y-0.5 rounded-xl border border-line-2 bg-white px-3.5 py-3 text-xs text-gray-600 shadow-float">
      <p className="mb-1.5 border-b border-line pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500">{String(item.value)}</p>
      <p>
        {period(driver.from_period, grain)}: {measureValue(item.from, measure)}
      </p>
      <p>
        {period(driver.to_period, grain)}: {measureValue(item.to, measure)}
      </p>
      <p className="pt-1 font-semibold text-text">
        Change: {signedValue(item.change, measure)} ({direction(item.change)})
      </p>
      {typeof item.share === 'number' && <p>{pct(item.share)} of the total change</p>}
    </div>
  )
}

const DriverCard = ({ driver }) => {
  const { measure = {}, dimension = {}, grain } = driver
  const items = (driver.items || []).map((it) => ({ ...it, name: String(it.value ?? '—') }))
  const range = periodRange(driver.from_period, driver.to_period, grain)
  const title = `${measure.label} change ${range} by ${dimension.label}`
  const TotalIcon = direction(driver.total_change) === 'up' ? FiArrowUpRight : direction(driver.total_change) === 'down' ? FiArrowDownRight : FiMinus
  const top = [...items].filter((it) => typeof it.share === 'number').sort((a, b) => Math.abs(b.share) - Math.abs(a.share))[0]
  const height = Math.max(120, items.length * 34 + 24)
  // Room beside the bars for their labels.
  const changes = items.map((it) => it.change).filter((v) => typeof v === 'number')
  const lo = Math.min(0, ...changes)
  const hi = Math.max(0, ...changes)
  const pad = (hi - lo || 1) * 0.5
  const domain = [lo < 0 ? lo - pad : 0, hi > 0 ? hi + pad : 0]
  return (
    <Card className="flex flex-col !p-0 overflow-hidden">
      <div className="flex items-start gap-3 px-5 pt-5">
        <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">
          <FiBarChart2 className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold leading-snug tracking-tight text-text">{title}</h3>
          <p className="mt-0.5 text-[12px] text-gray-500">Biggest movers first, by {dimension.label?.toLowerCase()}</p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 px-5">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Total change</p>
          <p className={`num text-[26px] font-bold leading-tight ${TONE_TEXT[tone(driver.total_change, measure)]}`}>
            {signedValue(driver.total_change, measure)}
          </p>
        </div>
        <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${PILL[tone(driver.total_change, measure)]}`}>
          <TotalIcon className="h-3.5 w-3.5" aria-hidden="true" /> {direction(driver.total_change)}
        </span>
        {top && typeof top.share === 'number' && (
          <p className="min-w-0 text-[12px] text-gray-600">
            <span className="font-semibold text-text">{top.name}</span> drove {pct(top.share)} of it
          </p>
        )}
      </div>

      <div className="mt-3 px-3" style={{ height }} aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={items} layout="vertical" margin={{ top: 4, right: 16, left: 4, bottom: 4 }} barCategoryGap="22%">
            <XAxis type="number" hide domain={domain} allowDataOverflow />
            <YAxis
              type="category"
              dataKey="name"
              width={96}
              tick={{ fontSize: 11, fill: AXIS }}
              tickFormatter={(v) => truncate(String(v))}
              tickLine={false}
              axisLine={false}
            />
            <ReferenceLine x={0} stroke="#a39cc4" />
            <Tooltip content={<DriverTooltip driver={driver} />} cursor={{ fill: '#f3f1fa' }} />
            <Bar dataKey="change" radius={[4, 4, 4, 4]} isAnimationActive={false} maxBarSize={22}>
              {items.map((it, i) => (
                <Cell key={`${i}-${it.name}`} fill={it.change >= 0 ? UP_COLOR : DOWN_COLOR} />
              ))}
              <LabelList dataKey="change" content={makeLabel(measure)} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-1 flex flex-wrap gap-x-4 border-t border-line bg-canvas/60 px-5 py-3 text-[11px] text-gray-600" aria-hidden="true">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: UP_COLOR }} /> Increase (+)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: DOWN_COLOR }} /> Decrease (−)
        </span>
      </p>
      {/* The chart as a table for screen readers. In a clipped div: a table ignores sr-only's 1px width,
          and would widen the page (a horizontal scrollbar). */}
      <div className="sr-only">
      <table>
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">{dimension.label}</th>
            <th scope="col">{period(driver.from_period, grain)}</th>
            <th scope="col">{period(driver.to_period, grain)}</th>
            <th scope="col">Change</th>
            <th scope="col">Share of the total change</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={`${i}-${it.name}`}>
              <th scope="row">{it.name}</th>
              <td>{measureValue(it.from, measure)}</td>
              <td>{measureValue(it.to, measure)}</td>
              <td>
                {signedValue(it.change, measure)} ({direction(it.change)})
              </td>
              <td>{pct(it.share)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </Card>
  )
}

const DriversSection = ({ analytics }) => {
  const drivers = (analytics.drivers || []).filter((d) => d.items?.length)
  if (!drivers.length) return null
  return (
    <Section id="drivers" title="What's driving the change" subtitle="Which groups moved the most between the last two complete periods">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {drivers.map((d, i) => (
          <DriverCard key={`${i}-${d.measure?.label}-${d.dimension?.ref}`} driver={d} />
        ))}
      </div>
    </Section>
  )
}

export default memo(DriversSection)
