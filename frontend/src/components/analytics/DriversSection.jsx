import { ResponsiveContainer, BarChart, Bar, Cell, LabelList, ReferenceLine, XAxis, YAxis, Tooltip } from 'recharts'
import { Card, DOWN_COLOR, Section, UP_COLOR, direction, measureValue, pct, period, periodRange, signedValue } from './common'

const AXIS = '#6b7280'
const truncate = (s, n = 16) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

// The signed change at the end of each bar: right of an increase, left of a decrease.
const makeLabel = (measure) => {
  const BarLabel = ({ x, y, width, height, value }) => {
    if (typeof value !== 'number') return null
    const left = Math.min(x, x + width)
    const right = Math.max(x, x + width)
    const up = value >= 0
    return (
      <text x={up ? right + 4 : left - 4} y={y + height / 2} dy="0.35em" textAnchor={up ? 'start' : 'end'} fontSize={11} fill="#374151">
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
    <div className="bg-white border border-gray-200 rounded-lg shadow-sm px-3 py-2 text-xs text-gray-700">
      <p className="font-semibold text-gray-900">{String(item.value)}</p>
      <p>
        {period(driver.from_period, grain)}: {measureValue(item.from, measure)}
      </p>
      <p>
        {period(driver.to_period, grain)}: {measureValue(item.to, measure)}
      </p>
      <p className="font-medium">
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
  const height = Math.max(120, items.length * 34 + 24)
  // Room beside the bars for their labels.
  const changes = items.map((it) => it.change).filter((v) => typeof v === 'number')
  const lo = Math.min(0, ...changes)
  const hi = Math.max(0, ...changes)
  const pad = (hi - lo || 1) * 0.5
  const domain = [lo < 0 ? lo - pad : 0, hi > 0 ? hi + pad : 0]
  return (
    <Card>
      <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
      <p className="text-[11px] text-gray-500">
        Total change: <span className="font-medium text-gray-700">{signedValue(driver.total_change, measure)}</span> ({direction(driver.total_change)}).
        {' '}Bars show each {dimension.label?.toLowerCase()}&apos;s change; the biggest movers first.
      </p>
      <div className="mt-2" style={{ height }} aria-hidden="true">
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
            <ReferenceLine x={0} stroke="#9ca3af" />
            <Tooltip content={<DriverTooltip driver={driver} />} cursor={{ fill: '#f3f4f6' }} />
            <Bar dataKey="change" radius={3} isAnimationActive={false} maxBarSize={22}>
              {items.map((it, i) => (
                <Cell key={`${i}-${it.name}`} fill={it.change >= 0 ? UP_COLOR : DOWN_COLOR} />
              ))}
              <LabelList dataKey="change" content={makeLabel(measure)} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-1 flex flex-wrap gap-x-4 text-[11px] text-gray-600" aria-hidden="true">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-3 h-3 rounded-sm" style={{ background: UP_COLOR }} /> Increase (+)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-3 h-3 rounded-sm" style={{ background: DOWN_COLOR }} /> Decrease (−)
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
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {drivers.map((d, i) => (
          <DriverCard key={`${i}-${d.measure?.label}-${d.dimension?.ref}`} driver={d} />
        ))}
      </div>
    </Section>
  )
}

export default DriversSection
