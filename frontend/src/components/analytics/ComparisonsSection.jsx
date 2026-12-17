import { FiAlertTriangle, FiArrowDown, FiArrowUp, FiInfo } from 'react-icons/fi'
import { Card, EmptyNote, Section, TONE_TEXT, measureValue, pct, signedChange, tone } from './common'

const Subheading = ({ children }) => <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">{children}</h3>

// ---- Concentration (breakdowns) ----

const BreakdownCard = ({ breakdown, accent }) => {
  const { measure = {}, dimension = {}, top_share: top = {} } = breakdown
  const items = breakdown.items || []
  const maxShare = Math.max(...items.map((it) => it.share || 0), 0.0001)
  const more = (breakdown.values_total || items.length) - items.length
  return (
    <Card>
      <h4 className="text-sm font-semibold text-gray-900">
        {measure.label} by {dimension.label}
      </h4>
      <ul className="mt-2 flex flex-wrap gap-1.5 text-xs">
        {typeof top.top1 === 'number' && <li className="rounded-full bg-gray-100 px-2.5 py-1 text-gray-700">Top 1 = {pct(top.top1)}</li>}
        {typeof top.top3 === 'number' && <li className="rounded-full bg-gray-100 px-2.5 py-1 text-gray-700">Top 3 = {pct(top.top3)}</li>}
        {typeof breakdown.pareto_n === 'number' && breakdown.values_total > 0 && (
          <li className="rounded-full bg-gray-100 px-2.5 py-1 text-gray-700">
            {breakdown.pareto_n} of {breakdown.values_total} make up 80%
          </li>
        )}
      </ul>
      <ol className="mt-3 space-y-1.5">
        {items.map((it, i) => (
          <li key={`${i}-${it.value}`} className="text-xs">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-gray-800 truncate" title={String(it.value)}>
                {String(it.value ?? '—')}
              </span>
              <span className="flex-shrink-0 tabular-nums text-gray-600">
                {measureValue(it.amount, measure)} · <span className="font-medium text-gray-800">{pct(it.share)}</span>
              </span>
            </div>
            <div className="mt-0.5 h-1.5 rounded-full bg-gray-100 overflow-hidden" aria-hidden="true">
              <div className="h-full rounded-full" style={{ width: `${Math.max(1, ((it.share || 0) / maxShare) * 100)}%`, background: accent }} />
            </div>
          </li>
        ))}
      </ol>
      {more > 0 && <p className="mt-2 text-[11px] text-gray-500">{more} more not shown.</p>}
    </Card>
  )
}

// ---- Gaps between groups ----

// A percent measure's gap is in points (avg - overall), as the insights say it; others are relative.
const GapRow = ({ label, group, measure, high, overall }) => {
  if (!group) return null
  const Icon = high ? FiArrowUp : FiArrowDown
  const points = typeof group.avg === 'number' && typeof overall === 'number' ? group.avg - overall : null
  return (
    <div className="flex items-start gap-2">
      <Icon className={`w-4 h-4 mt-0.5 flex-shrink-0 ${TONE_TEXT[tone(high ? 1 : -1, measure)]}`} aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-[11px] text-gray-500">{label}</p>
        <p className="text-sm font-semibold text-gray-900 truncate" title={String(group.value)}>
          {String(group.value)}
        </p>
        <p className="text-xs text-gray-600 tabular-nums">
          {measureValue(group.avg, measure)}, {signedChange(measure, group.diff_pct, points)} {group.diff_pct >= 0 ? 'above' : 'below'} average
          {typeof group.n === 'number' && <span className="text-gray-400"> · {group.n.toLocaleString()} rows</span>}
        </p>
      </div>
    </div>
  )
}

const GapCard = ({ gap }) => {
  const { measure = {}, dimension = {} } = gap
  const aggWord = measure.agg === 'avg' || !measure.agg ? 'Average' : measure.agg
  return (
    <Card>
      <h4 className="text-sm font-semibold text-gray-900">
        {measure.label} by {dimension.label}
      </h4>
      <p className="text-[11px] text-gray-500">
        {aggWord} overall: <span className="font-medium text-gray-700">{measureValue(gap.overall, measure)}</span>
      </p>
      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <GapRow label="Highest" group={gap.high} measure={measure} overall={gap.overall} high />
        <GapRow label="Lowest" group={gap.low} measure={measure} overall={gap.overall} high={false} />
      </div>
    </Card>
  )
}

// ---- Correlations ----

const strength = (r) => {
  const a = Math.abs(r)
  const how = a >= 0.8 ? 'Strongly' : a >= 0.6 ? 'Moderately' : 'Somewhat'
  return `${how} ${r >= 0 ? 'rise together' : 'move in opposite directions'}`
}

// r on a -1..1 track, filled from the centre.
const RBar = ({ r, accent }) => {
  const width = Math.min(1, Math.abs(r)) * 50
  return (
    <div className="relative h-2 rounded-full bg-gray-100" aria-hidden="true">
      <div className="absolute inset-y-0 left-1/2 w-px bg-gray-400" />
      <div className="absolute inset-y-0 rounded-full" style={{ background: accent, width: `${width}%`, left: r >= 0 ? '50%' : `${50 - width}%` }} />
    </div>
  )
}

const CorrelationCard = ({ c, accent }) => (
  <Card>
    <h4 className="text-sm font-semibold text-gray-900">
      {c.a?.label} and {c.b?.label}
    </h4>
    <p className="text-xs text-gray-700 mt-0.5">{strength(c.r)}</p>
    <div className="mt-2">
      <RBar r={c.r} accent={accent} />
      <div className="mt-0.5 flex justify-between text-[10px] text-gray-400" aria-hidden="true">
        <span>−1</span>
        <span>0</span>
        <span>+1</span>
      </div>
    </div>
    <p className="text-[11px] text-gray-500 tabular-nums">
      r = {c.r.toLocaleString('en-US', { maximumFractionDigits: 2 }).replace(/^-/, '−')}
      {typeof c.n === 'number' && ` · ${c.n.toLocaleString()} rows`}
    </p>
  </Card>
)

// ---- Outliers ----

const OutlierCard = ({ o }) => {
  const col = o.column || {}
  return (
    <Card>
      <h4 className="flex items-center gap-1.5 text-sm font-semibold text-gray-900">
        <FiAlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0" aria-hidden="true" />
        {col.label}
      </h4>
      <p className="mt-1 text-sm text-gray-700">
        {o.count.toLocaleString()} unusually high {o.count === 1 ? 'value' : 'values'}, above {measureValue(o.threshold, col)}
      </p>
      <p className="mt-1 text-xs text-gray-500 tabular-nums">
        Highest {measureValue(o.max, col)} · typical (median) {measureValue(o.median, col)}
      </p>
    </Card>
  )
}

const ComparisonsSection = ({ analytics, accent }) => {
  const breakdowns = (analytics.breakdowns || []).filter((b) => b.items?.length)
  const gaps = (analytics.gaps || []).filter((g) => g.high || g.low)
  const correlations = (analytics.correlations || []).filter((c) => typeof c.r === 'number')
  const outliers = (analytics.outliers || []).filter((o) => typeof o.count === 'number')
  const empty = !breakdowns.length && !gaps.length && !correlations.length && !outliers.length
  return (
    <Section id="comparisons" title="Breakdown and comparisons" subtitle="Where the totals come from, gaps between groups, related measures and unusual values">
      {empty && <EmptyNote>No notable concentration, gaps, relationships or unusual values in this data.</EmptyNote>}

      {breakdowns.length > 0 && (
        <div className="space-y-2">
          <Subheading>Concentration</Subheading>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {breakdowns.map((b, i) => (
              <BreakdownCard key={`${i}-${b.measure?.label}-${b.dimension?.ref}`} breakdown={b} accent={accent} />
            ))}
          </div>
        </div>
      )}

      {gaps.length > 0 && (
        <div className="space-y-2">
          <Subheading>Gaps between groups</Subheading>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {gaps.map((g, i) => (
              <GapCard key={`${i}-${g.measure?.label}-${g.dimension?.ref}`} gap={g} />
            ))}
          </div>
        </div>
      )}

      {correlations.length > 0 && (
        <div className="space-y-2">
          <Subheading>Measures that move together</Subheading>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {correlations.map((c, i) => (
              <CorrelationCard key={`${i}-${c.a?.ref}-${c.b?.ref}`} c={c} accent={accent} />
            ))}
          </div>
          <p className="flex items-start gap-1.5 text-xs text-gray-600">
            <FiInfo className="w-3.5 h-3.5 mt-0.5 flex-shrink-0 text-gray-400" aria-hidden="true" />
            Correlation isn&apos;t causation: two measures that move together don&apos;t show that one causes the other.
          </p>
        </div>
      )}

      {outliers.length > 0 && (
        <div className="space-y-2">
          <Subheading>Unusual values</Subheading>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {outliers.map((o, i) => (
              <OutlierCard key={`${i}-${o.column?.ref}`} o={o} />
            ))}
          </div>
          <p className="text-[11px] text-gray-500">Unusually high: far above the middle half of the values (more than 3× the interquartile range above the upper quartile).</p>
        </div>
      )}
    </Section>
  )
}

export default ComparisonsSection
