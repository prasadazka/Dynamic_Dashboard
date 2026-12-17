import { useEffect, useId, useState } from 'react'
import { FiChevronDown, FiChevronRight, FiRefreshCw } from 'react-icons/fi'
import { getPreview } from '../../api/datasets'
import { DataTable } from '../dataset/ChartCard'
import { formatCell, formatTableValue, isPlainIntegerColumn, prettyName } from '../../utils/format'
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
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">{table.label}</h3>
          <p className="text-[11px] text-gray-500">
            {table.rows.toLocaleString()} rows · {columns.length} columns
            {table.source ? ` · from ${table.source}` : ''}
          </p>
        </div>
        <button
          type="button"
          aria-expanded={preview}
          aria-controls={previewId}
          onClick={() => {
            setLoaded(true)
            setPreview((v) => !v)
          }}
          className="inline-flex items-center gap-1 text-xs font-medium text-gray-600 border border-gray-200 rounded-lg px-3 py-1.5 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
        >
          {preview ? <FiChevronDown className="w-3.5 h-3.5" aria-hidden="true" /> : <FiChevronRight className="w-3.5 h-3.5" aria-hidden="true" />}
          {preview ? 'Hide rows' : 'Preview rows'}
        </button>
      </div>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-xs">
          <caption className="sr-only">Columns of {table.label}</caption>
          <thead className="bg-gray-50">
            <tr>
              {['Column', 'Type', 'Role', 'Empty', 'Distinct', 'Range or top values'].map((h) => (
                <th
                  key={h}
                  scope="col"
                  className={`font-semibold text-gray-600 px-2 py-1.5 border-b border-gray-200 whitespace-nowrap ${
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
              <tr key={c.name} className="border-b border-gray-100 last:border-0 align-top">
                <th scope="row" className="text-left font-medium text-gray-900 px-2 py-1.5" title={c.label && c.label !== c.display ? `In the file: ${c.label}` : undefined}>
                  {c.display || c.label || prettyName(c.name)}
                </th>
                <td className="px-2 py-1.5 text-gray-700">{c.dtype || '—'}</td>
                <td className="px-2 py-1.5 text-gray-700">{c.role ? prettyName(c.role) : '—'}</td>
                <td className="px-2 py-1.5 text-gray-700 text-right tabular-nums">{emptyPct(c.null_pct)}</td>
                <td className="px-2 py-1.5 text-gray-700 text-right tabular-nums">{isNum(c.distinct) ? c.distinct.toLocaleString() : '—'}</td>
                <td className="px-2 py-1.5 text-gray-700 min-w-[10rem]">{valuesSummary(c)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div id={previewId} className={preview ? 'mt-3 border-t border-gray-100 pt-3' : 'hidden'}>
        {loaded && <Preview datasetId={datasetId} table={table} />}
      </div>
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

export default ProfileSection
