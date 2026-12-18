import { memo } from 'react'
import { FiAlertTriangle, FiArrowDown, FiArrowUp, FiInfo, FiLink2, FiPieChart, FiSliders } from 'react-icons/fi'
import Tooltip from '../ui/Tooltip'
import { Card, EmptyNote, Section, TONE_TEXT, measureValue, pct, signedChange, tone } from './common'

const Subheading = ({ Icon, title, hint, count }) => (
  <div className="flex items-center gap-3 pt-3">
    <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">
      <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
    </span>
    <div className="min-w-0">
      <h3 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-text">
        {title}
        {typeof count === 'number' && <span className="rounded-full bg-sunken px-2 py-0.5 text-[11px] font-semibold tabular-nums text-gray-600">{count}</span>}
      </h3>
      {hint && <p className="text-[12px] text-gray-500">{hint}</p>}
    </div>
    <span className="ml-2 h-px flex-1 bg-line-2" aria-hidden="true" />
  </div>
)

// ---- Concentration (breakdowns) ----

const BreakdownCard = ({ breakdown, accent }) => {
  const { measure = {}, dimension = {}, top_share: top = {} } = breakdown
  const items = breakdown.items || []
  const maxShare = Math.max(...items.map((it) => it.share || 0), 0.0001)
  const more = (breakdown.values_total || items.length) - items.length
  return (
    <Card>
      <h4 className="text-[15px] font-semibold tracking-normal text-text">
        {measure.label} by {dimension.label}
      </h4>
      {typeof top.top1 === 'number' && items[0] && (
        <p className="mt-2 text-[12px] text-gray-500">
          <span className="num text-[26px] font-bold leading-none text-text">{pct(top.top1)}</span>{' '}
          comes from <span className="font-medium text-gray-700">{String(items[0].value ?? '—')}</span>
        </p>
      )}
      <ul className="mt-3 flex flex-wrap gap-1.5 text-[11.5px]">
        {typeof top.top3 === 'number' && <li className="rounded-full bg-sunken px-2.5 py-1 font-medium text-gray-700">Top 3 = {pct(top.top3)}</li>}
        {typeof breakdown.pareto_n === 'number' && breakdown.values_total > 0 && (
          <li className="rounded-full bg-sunken px-2.5 py-1 font-medium text-gray-700">
            {breakdown.pareto_n} of {breakdown.values_total} make up 80%
          </li>
        )}
      </ul>
      <ol className="mt-3 space-y-1.5">
        {items.map((it, i) => (
          <li key={`${i}-${it.value}`} className="text-xs">
            <div className="flex items-baseline justify-between gap-2">
              <Tooltip label={String(it.value)} side="top" className="min-w-0 flex">
                <span className="truncate text-gray-800"><span className="mr-2 inline-block w-4 font-mono text-[10.5px] tabular-nums text-gray-400">{i + 1}</span>{String(it.value ?? '—')}</span>
              </Tooltip>
              <span className="flex-shrink-0 tabular-nums text-gray-500">
                {measureValue(it.amount, measure)} · <span className="font-semibold text-gray-900">{pct(it.share)}</span>
              </span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-sunken" aria-hidden="true">
              <div className="h-full rounded-full" style={{ width: `${Math.max(1, ((it.share || 0) / maxShare) * 100)}%`, background: accent, opacity: i === 0 ? 1 : 0.4 }} />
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
const TILE = { good: 'border-emerald-100 bg-emerald-50/50', bad: 'border-red-100 bg-red-50/50', neutral: 'border-line bg-canvas' }

const GapRow = ({ label, group, measure, high, overall }) => {
  if (!group) return null
  const Icon = high ? FiArrowUp : FiArrowDown
  const points = typeof group.avg === 'number' && typeof overall === 'number' ? group.avg - overall : null
  return (
    <div className={`flex items-start gap-3 rounded-xl border px-3.5 py-3 ${TILE[tone(high ? 1 : -1, measure)]}`}>
      <span className={`mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-white ${TONE_TEXT[tone(high ? 1 : -1, measure)]}`}>
        <Icon className="h-4 w-4" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{label}</p>
        <Tooltip label={String(group.value)} side="top" className="min-w-0 flex">
          <p className="truncate text-sm font-semibold text-text">{String(group.value)}</p>
        </Tooltip>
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
      <h4 className="text-[15px] font-semibold tracking-normal text-text">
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
    <div className="relative h-2 rounded-full bg-sunken" aria-hidden="true">
      <div className="absolute inset-y-0 left-1/2 w-px bg-gray-400" />
      <div className="absolute inset-y-0 rounded-full" style={{ background: accent, width: `${width}%`, left: r >= 0 ? '50%' : `${50 - width}%` }} />
    </div>
  )
}

const CorrelationCard = ({ c, accent }) => (
  <Card>
    <h4 className="text-[15px] font-semibold tracking-tight text-text">
      {c.a?.label} and {c.b?.label}
    </h4>
    <p className="mt-2 flex items-center justify-between gap-2">
      <span className="rounded-full bg-brand-soft px-2.5 py-1 text-xs font-semibold text-brand-ink">{strength(c.r)}</span>
      <span className="num text-[22px] font-bold leading-none text-text">
        {c.r.toLocaleString('en-US', { maximumFractionDigits: 2 }).replace(/^-/, '−')}
      </span>
    </p>
    <div className="mt-3">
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
      <h4 className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight text-text">
        <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
          <FiAlertTriangle className="h-4 w-4" aria-hidden="true" />
        </span>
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
        <div className="space-y-4">
          <Subheading Icon={FiPieChart} title="Concentration" hint="How much of each total comes from a few groups" count={breakdowns.length} />
          <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-2 xl:grid-cols-3">
            {breakdowns.map((b, i) => (
              <BreakdownCard key={`${i}-${b.measure?.label}-${b.dimension?.ref}`} breakdown={b} accent={accent} />
            ))}
          </div>
        </div>
      )}

      {gaps.length > 0 && (
        <div className="space-y-2">
          <Subheading Icon={FiSliders} title="Gaps between groups" hint="Highest and lowest group against the overall figure" count={gaps.length} />
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {gaps.map((g, i) => (
              <GapCard key={`${i}-${g.measure?.label}-${g.dimension?.ref}`} gap={g} />
            ))}
          </div>
        </div>
      )}

      {correlations.length > 0 && (
        <div className="space-y-2">
          <Subheading Icon={FiLink2} title="Measures that move together" hint="Relationships between pairs of measures" count={correlations.length} />
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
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
          <Subheading Icon={FiAlertTriangle} title="Unusual values" hint="Values far outside the normal range" count={outliers.length} />
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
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

export default memo(ComparisonsSection)
