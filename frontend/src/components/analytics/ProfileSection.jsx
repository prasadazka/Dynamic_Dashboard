import { memo, useEffect, useId, useState } from 'react'
import { FiChevronDown, FiChevronRight, FiDatabase, FiRefreshCw } from 'react-icons/fi'
import { getPreview } from '../../api/datasets'
import { DataTable } from '../dataset/ChartCard'
import { formatCell, formatTableValue, isPlainIntegerColumn, prettyName } from '../../utils/format'
import Tooltip from '../ui/Tooltip'
import { Card, Section } from './common'

const PREVIEW_ROWS = 50
const isAbort = (err) => err?.name === 'AbortError'
const isNum = (v) => typeof v === 'number' && Number.isFinite(v)

// The column's range ("1 – 250", "Jan 2, 2024 – Dec 30, 2024") or its most common values.
function valuesSummary(col) {
  if (Array.isArray(col.top_values) && col.top_values.length && !['number', 'integer', 'date'].includes(col.dtype)) {
    return col.top_values
      .slice(0, 5)
      .map((t) => (t && typeof t === 'object' ? `${formatCell(t.value)}${isNum(t.count) ? ` (${t.count.toLocaleString()})` : ''}` : formatCell(t)))
      .join(', ')
  }
  if (col.min == null && col.max == null) return '—'
  const plain = isPlainIntegerColumn(col.name, [col.min, col.max])
  const money = col.hint === 'currency' ? { format: 'currency', currency: col.currency || null } : {}
  const show = (v) => (isNum(v) ? formatTableValue(v, { plainInteger: plain, ...money }) : formatCell(v))
  return col.min === col.max ? show(col.min) : `${show(col.min)} – ${show(col.max)}`
}

// null_pct comes from the profile as a 0-100 percentage.
const emptyPct = (v) => (isNum(v) ? `${v.toLocaleString('en-US', { maximumFractionDigits: 1 })}%` : '—')

const Stat = ({ label, value, hint }) => (
  <li className="min-w-0 rounded-xl border border-line bg-canvas px-3.5 py-3">
    <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{label}</p>
    <p className="num text-xl font-bold leading-tight text-text">{value}</p>
    {hint && <p className="truncate text-[11px] text-gray-500">{hint}</p>}
  </li>
)

// How full a column is: the bar is the share of rows that have a value.
const Fill = ({ nullPct }) => {
  if (!isNum(nullPct)) return <span className="text-gray-400">—</span>
  const filled = Math.max(0, Math.min(100, 100 - nullPct))
  const tone = nullPct === 0 ? 'bg-emerald-500' : nullPct < 20 ? 'bg-amber-400' : 'bg-red-500'
  return (
    <div className="flex items-center justify-end gap-2">
      <span className="tabular-nums">{emptyPct(nullPct)}</span>
      <span className="h-1.5 w-14 overflow-hidden rounded-full bg-sunken" aria-hidden="true">
        <span className={`block h-full rounded-full ${tone}`} style={{ width: `${filled}%` }} />
      </span>
    </div>
  )
}

const Pill = ({ children }) => <span className="inline-flex rounded-full bg-sunken px-2 py-0.5 text-[11px] font-medium text-gray-700">{children}</span>

const Preview = ({ datasetId, table }) => {
  const [state, setState] = useState({ data: null, error: null })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setState({ data: null, error: null })
    getPreview(datasetId, table.name, PREVIEW_ROWS, { signal: controller.signal })
      .then((data) => setState({ data, error: null }))
      .catch((err) => !isAbort(err) && setState({ data: null, error: err }))
    return () => controller.abort()
  }, [datasetId, table.name, attempt])

  if (state.error) {
    return (
      <p role="alert" className="text-sm text-red-700 flex items-center gap-2">
        Couldn&apos;t load the rows. {state.error.message}
        <button type="button" onClick={() => setAttempt((n) => n + 1)} className="inline-flex items-center gap-1 text-xs font-semibold hover:underline">
          <FiRefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Retry
        </button>
      </p>
    )
  }
  if (!state.data) {
    return (
      <p role="status" className="text-sm text-gray-500 py-4 text-center">
        Loading rows…
      </p>
    )
  }
  const { columns = [], rows = [] } = state.data
  return (
    <>
      <DataTable columns={columns} rows={rows} nowrap />
      <p className="mt-1 text-[11px] text-gray-400">
        The first {rows.length.toLocaleString()} of {table.rows.toLocaleString()} rows.
      </p>
    </>
  )
}

const TableProfile = ({ datasetId, table }) => {
  const [preview, setPreview] = useState(false)
  const [loaded, setLoaded] = useState(false) // loaded once on first open, then kept while hidden
  const previewId = useId()
  const columns = table.columns || []
  const nulls = columns.filter((c) => isNum(c.null_pct))
  const complete = nulls.length ? 100 - nulls.reduce((a, c) => a + c.null_pct, 0) / nulls.length : null
  const withEmpty = nulls.filter((c) => c.null_pct > 0).length
  return (
    <Card className="!p-0 overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">
            <FiDatabase className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <div className="min-w-0">
          <h3 className="text-[15px] font-semibold tracking-tight text-text">{table.label}</h3>
          <p className="text-[11px] text-gray-500">
            {table.rows.toLocaleString()} rows · {columns.length} columns
            {table.source ? ` · from ${table.source}` : ''}
          </p>
          </div>
        </div>
        <button
          type="button"
          aria-expanded={preview}
          aria-controls={previewId}
          onClick={() => {
            setLoaded(true)
            setPreview((v) => !v)
          }}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-2 bg-white px-3 text-[13px] font-semibold text-gray-700 transition-colors hover:bg-sunken focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          {preview ? <FiChevronDown className="w-3.5 h-3.5" aria-hidden="true" /> : <FiChevronRight className="w-3.5 h-3.5" aria-hidden="true" />}
          {preview ? 'Hide rows' : 'Preview rows'}
        </button>
      </div>

      <ul className="mt-4 grid grid-cols-2 gap-2.5 px-5 md:grid-cols-4">
        <Stat label="Rows" value={table.rows.toLocaleString()} />
        <Stat label="Columns" value={columns.length.toLocaleString()} />
        <Stat label="Complete" value={complete == null ? '—' : emptyPct(complete)} hint="share of cells with a value" />
        <Stat label="With gaps" value={withEmpty.toLocaleString()} hint={withEmpty === 1 ? 'column has empty values' : 'columns have empty values'} />
      </ul>

      <div className="mx-5 mt-4 overflow-x-auto rounded-xl border border-line">
        <table className="w-full text-xs">
          <caption className="sr-only">Columns of {table.label}</caption>
          <thead className="bg-canvas">
            <tr>
              {['Column', 'Type', 'Role', 'Empty', 'Distinct', 'Range or top values'].map((h) => (
                <th
                  key={h}
                  scope="col"
                  className={`text-[11px] font-semibold uppercase tracking-wide text-gray-500 px-3 py-2.5 border-b border-line-2 whitespace-nowrap ${
                    h === 'Empty' || h === 'Distinct' ? 'text-right' : 'text-left'
                  }`}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {columns.map((c) => (
              <tr key={c.name} className="border-b border-line align-top last:border-0 hover:bg-canvas/70">
                <th scope="row" className="px-3 py-2.5 text-left font-semibold text-text">
                  <Tooltip label={`In the file: ${c.label}`} side="top" disabled={!(c.label && c.label !== c.display)}>
                    <span>{c.display || c.label || prettyName(c.name)}</span>
                  </Tooltip>
                </th>
                <td className="px-3 py-2.5 text-gray-700">{c.dtype ? <Pill>{c.dtype}</Pill> : '—'}</td>
                <td className="px-3 py-2.5 text-gray-700">{c.role ? <Pill>{prettyName(c.role)}</Pill> : '—'}</td>
                <td className="px-3 py-2.5 text-gray-700">
                  <Fill nullPct={c.null_pct} />
                </td>
                <td className="px-3 py-2.5 text-gray-700 text-right tabular-nums">{isNum(c.distinct) ? c.distinct.toLocaleString() : '—'}</td>
                <td className="px-3 py-2.5 text-gray-700 min-w-[10rem]">{valuesSummary(c)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div id={previewId} className={preview ? 'mt-4 border-t border-line px-5 py-4' : 'hidden'}>
        {loaded && <Preview datasetId={datasetId} table={table} />}
      </div>
      <div className="h-5" aria-hidden="true" />
    </Card>
  )
}

const ProfileSection = ({ dataset }) => {
  const tables = dataset.tables || []
  if (!tables.length) return null
  return (
    <Section id="profile" title="Data profile" subtitle="What's in each table: column types, empty values and ranges">
      <div className="space-y-4">
        {tables.map((t) => (
          <TableProfile key={t.name} datasetId={dataset.id} table={t} />
        ))}
      </div>
    </Section>
  )
}

export default memo(ProfileSection)
