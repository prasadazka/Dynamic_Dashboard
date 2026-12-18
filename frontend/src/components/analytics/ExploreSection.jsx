import { memo, Children, useEffect, useId, useMemo, useState } from 'react'
import { FiAlertCircle, FiBarChart2, FiGrid, FiPieChart, FiRefreshCw, FiTrendingUp } from 'react-icons/fi'
import { runQuery } from '../../api/datasets'
import ChartCard from '../dataset/ChartCard'
import { filterNote } from '../dataset/FilterBar'
import UiSelect from '../ui/Select'
import { Section } from './common'

const AGG_LABELS = { sum: 'Total', avg: 'Average', min: 'Minimum', max: 'Maximum', count: 'Count', count_distinct: 'Distinct count' }
const CHART_TYPES = [
  { value: 'bar', label: 'Bar', Icon: FiBarChart2 },
  { value: 'line', label: 'Line', Icon: FiTrendingUp },
  { value: 'pie', label: 'Pie', Icon: FiPieChart },
  { value: 'table', label: 'Table', Icon: FiGrid },
]
const TOP_N = [10, 20, 50]
const GRAIN_ORDER = ['day', 'week', 'month', 'quarter', 'year']
const isAbort = (err) => err?.name === 'AbortError'

// Filter edits (typing a date) settle before the chart is rebuilt.
function useDebounced(value, ms) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return debounced
}

// Mid-sentence label: "Customer Name" -> "customer name", keeping acronyms ("Customer ID" -> "customer ID").
const lower = (s) => (s ? s.replace(/\b[A-Z][a-z]+\b/g, (w) => w.toLowerCase()) : s)

const columnOf = (ref, tables) => {
  if (!ref) return null
  const [table, column] = ref.split('.')
  return tables.find((t) => t.name === table)?.columns?.find((c) => c.name === column) || null
}

// The first chart: a summable measure (revenue, units) rather than an id count, by a dimension with a
// handful of values (2-12) rather than one value per row; else a date, else the first group.
function defaultChoice(measures, groups, tables) {
  const firstRef = measures.findIndex((m) => m.ref)
  const summable = measures.findIndex((m) => m.ref && m.aggs?.includes('sum'))
  const mi = Math.max(0, summable >= 0 ? summable : firstRef)
  const distinct = (g) => columnOf(g.ref, tables)?.distinct
  const sized = groups.findIndex((g) => g.kind !== 'date' && distinct(g) >= 2 && distinct(g) <= 12)
  const date = groups.findIndex((g) => g.kind === 'date')
  const dimension = groups.findIndex((g) => g.kind !== 'date')
  const gi = Math.max(0, [sized, date, dimension].find((i) => i >= 0) ?? 0)
  return { mi, gi }
}

function measureName(measure, agg) {
  if (agg === 'count' && !measure.ref) return measure.label || 'Rows'
  const word = AGG_LABELS[agg] || agg
  return measure.label?.toLowerCase().startsWith(word.toLowerCase()) ? measure.label : `${word} ${lower(measure.label)}`
}

// Like the dashboard (execute._scale): avg/min/max of a percent column holding fractions (0-1) is shown as 0-100.
function percentScale(measure, agg, tables) {
  if (measure.format !== 'percent' || !['avg', 'min', 'max'].includes(agg) || !measure.ref) return 1
  const col = columnOf(measure.ref, tables)
  if (!col) return 1
  if (col.dtype === 'boolean') return 100
  const fraction = typeof col.min === 'number' && typeof col.max === 'number' && col.min >= 0 && col.max <= 1
  return fraction ? 100 : 1
}

// Same shape as a native <select> with <option> children, drawn with the themed dropdown.
const Select = ({ label, value, onChange, children, disabled = false }) => {
  const id = useId()
  const options = Children.toArray(children).map((c) => ({ value: c.props.value, label: Array.isArray(c.props.children) ? c.props.children.join('') : String(c.props.children) }))
  return (
    <div className="flex min-w-0 flex-col">
      <label htmlFor={id} className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
        {label}
      </label>
      <UiSelect id={id} value={value} onChange={onChange} options={options} disabled={disabled} />
    </div>
  )
}

const Group = ({ title, step, children }) => (
  <fieldset className="space-y-3 border-0 p-0">
    <legend className="mb-3 flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.08em] text-gray-500">
      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-soft text-[11px] text-brand-ink">{step}</span>
      {title}
    </legend>
    {children}
  </fieldset>
)

const Segmented = ({ label, value, onChange, items }) => (
  <div>
    <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">{label}</p>
    <div role="radiogroup" aria-label={label} className="flex gap-1 rounded-xl bg-sunken p-1">
      {items.map(({ value: v, label: l, Icon }) => {
        const on = v === value
        return (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(v)}
            className={`flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg text-[12px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${on ? 'bg-white text-brand-ink shadow-card' : 'text-gray-600 hover:text-text'}`}
          >
            {Icon && <Icon className="h-3.5 w-3.5" aria-hidden="true" />}
            {l}
          </button>
        )
      })}
    </div>
  </div>
)

const ExploreSection = ({ dataset, filters, options, accent }) => {
  const explore = dataset.explore
  const measures = useMemo(() => explore?.measures || [], [explore])
  const groups = useMemo(() => explore?.groups || [], [explore])
  const { mi: firstMeasure, gi: firstGroup } = defaultChoice(measures, groups, dataset.tables || [])

  const [mi, setMi] = useState(firstMeasure)
  const [agg, setAgg] = useState(() => {
    const aggs = measures[firstMeasure]?.aggs || []
    return aggs.includes('sum') ? 'sum' : aggs[0] || 'count'
  })
  const [gi, setGi] = useState(firstGroup)
  const [grain, setGrain] = useState(null)
  const [type, setType] = useState(groups[firstGroup]?.kind === 'date' ? 'line' : 'bar')
  const [topN, setTopN] = useState(10)
  const [result, setResult] = useState(null) // {chart, filters}
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const [attempt, setAttempt] = useState(0)

  const measure = measures[mi]
  const group = groups[gi]
  const grains = group?.kind === 'date' ? (group.grains?.length ? group.grains : GRAIN_ORDER) : []
  const activeGrain = grains.length ? (grains.includes(grain) ? grain : grains.includes('month') ? 'month' : grains[0]) : null
  const filterKey = useDebounced(JSON.stringify(filters), 300)

  const chooseMeasure = (value) => {
    const i = Number(value)
    setMi(i)
    const aggs = measures[i]?.aggs || []
    if (!aggs.includes(agg)) setAgg(aggs.includes('sum') ? 'sum' : aggs[0] || 'count')
  }
  const chooseGroup = (value) => {
    const i = Number(value)
    const kind = groups[i]?.kind
    setGi(i)
    if (kind === 'date' && type === 'pie') setType('line')
    else if (kind !== 'date' && type === 'line') setType('bar')
  }

  useEffect(() => {
    if (!explore || !measure || !group) return undefined
    const controller = new AbortController()
    const isDate = group.kind === 'date'
    const name = measureName(measure, agg)
    const query = {
      base: explore.base,
      measures: [{ agg, ...(measure.ref ? { column: measure.ref } : {}), as: name }],
      group_by: [{ column: group.ref, ...(isDate && activeGrain ? { grain: activeGrain } : {}) }],
      // Dates: the most recent N periods (reversed below to read left to right); otherwise the top N.
      ...(isDate ? { sort: { by: group.ref, dir: 'desc' } } : {}),
      limit: topN,
    }
    const requested = JSON.parse(filterKey)
    setLoading(true)
    setError(null)
    runQuery(dataset.id, query, requested, { signal: controller.signal })
      .then((res) => {
        const columns = res.columns || []
        const scale = percentScale(measure, agg, dataset.tables || [])
        let rows = (res.rows || []).map((row) =>
          Object.fromEntries(columns.map((c, j) => [c, j > 0 && scale !== 1 && typeof row[j] === 'number' ? row[j] * scale : row[j]])),
        )
        if (isDate) rows = rows.reverse()
        const groupLabel = isDate && activeGrain ? `${activeGrain} of ${lower(group.label)}` : lower(group.label)
        const chart = {
          title: isDate ? `${name} by ${groupLabel}` : `${name} by ${groupLabel} (top ${topN})`,
          description: res.description,
          x: columns[0],
          series: columns.slice(1),
          rows,
          format: ['count', 'count_distinct'].includes(agg) ? 'number' : measure.format || 'number',
          x_grain: isDate ? activeGrain : null,
          currency: measure.currency || null,
          truncated: Boolean(res.more_rows),
          skipped_filters: res.skipped_filters,
          filtered: res.filtered,
        }
        setResult({ chart, filters: requested })
      })
      .catch((err) => !isAbort(err) && setError(err))
      .finally(() => !controller.signal.aborted && setLoading(false))
    return () => controller.abort()
  }, [explore, measure, group, agg, activeGrain, topN, filterKey, dataset.id, dataset.tables, attempt])

  if (!explore || !measures.length || !groups.length) return null

  // The chart type only changes how the same rows are drawn: no refetch.
  const chart = result ? { ...result.chart, type } : null
  // The query response may not say which filters applied; then no per-card note.
  const note = chart && Array.isArray(chart.skipped_filters) ? filterNote(chart, result.filters, options) : null

  return (
    <Section id="explore" title="Explore" subtitle="Build your own chart. It uses the current filters.">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
        <aside aria-label="Chart builder" className="space-y-6 self-start rounded-2xl border border-line bg-white p-5 shadow-card">
          <Group step={1} title="Measure">
            <Select label="What to measure" value={mi} onChange={chooseMeasure}>
              {measures.map((m, i) => (
                <option key={`${i}-${m.ref}`} value={i}>
                  {m.label}
                </option>
              ))}
            </Select>
            <Select label="Calculation" value={agg} onChange={setAgg} disabled={(measure?.aggs || []).length < 2}>
              {(measure?.aggs || []).map((a) => (
                <option key={a} value={a}>
                  {a === 'count' && !measure.ref ? 'Count' : AGG_LABELS[a] || a}
                </option>
              ))}
            </Select>
          </Group>
          <Group step={2} title="Group by">
            <Select label="Split by" value={gi} onChange={chooseGroup}>
              {groups.map((g, i) => (
                <option key={`${i}-${g.ref}`} value={i}>
                  {g.label}
                </option>
              ))}
            </Select>
            {grains.length > 0 && (
              <Select label="Period" value={activeGrain} onChange={setGrain}>
                {grains.map((g) => (
                  <option key={g} value={g}>
                    {g.charAt(0).toUpperCase() + g.slice(1)}
                  </option>
                ))}
              </Select>
            )}
          </Group>
          <Group step={3} title="Display">
            <Segmented label="Chart" value={type} onChange={setType} items={CHART_TYPES} />
            <Segmented
              label={group?.kind === 'date' ? 'Latest periods' : 'Show top'}
              value={topN}
              onChange={setTopN}
              items={TOP_N.map((n) => ({ value: n, label: String(n) }))}
            />
          </Group>
          <p className="border-t border-line pt-3 text-[12px] text-gray-500">
            Uses the filters above.{' '}
            {loading && (
              <span role="status" className="font-medium text-brand">
                Updating…
              </span>
            )}
          </p>
        </aside>

        <div className="min-w-0 space-y-4">
      {error && (
        <div role="alert" className="flex items-start sm:items-center justify-between gap-3 bg-red-50 border border-red-200 text-red-800 rounded-xl px-4 py-2.5 text-sm">
          <p className="flex items-start gap-2">
            <FiAlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" aria-hidden="true" />
            <span>Couldn&apos;t build this chart. {error.message}</span>
          </p>
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className="flex-shrink-0 inline-flex items-center gap-1 text-xs font-semibold hover:underline">
            <FiRefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Retry
          </button>
        </div>
      )}

      {chart ? (
        <div className={`transition-opacity ${loading ? 'opacity-60' : ''}`} aria-busy={loading}>
          <ChartCard chart={chart} accent={accent} currency={chart.currency} filterNote={note} />
        </div>
      ) : (
        !error && <div className="h-72 animate-pulse rounded-2xl bg-sunken" aria-hidden="true" />
      )}
        </div>
      </div>
    </Section>
  )
}

export default memo(ExploreSection)
