import { FiFilter, FiX } from 'react-icons/fi'

// Turns the UI state {column: value | {from, to}} into backend filters.
export function toFilters(state) {
  return Object.entries(state).flatMap(([column, v]) => {
    if (v && typeof v === 'object') {
      if (!v.from && !v.to) return []
      return [{ column, op: 'between', value: [v.from || '1900-01-01', v.to || '2999-12-31'] }]
    }
    return v ? [{ column, op: 'in', value: [v] }] : []
  })
}

// Keeps only columns offered in dashboard.filters, with values of the right shape (e.g. from the URL).
export function sanitizeFilterState(state, options = []) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return {}
  const out = {}
  for (const opt of options) {
    const v = state[opt.column]
    if (opt.kind === 'date' && v && typeof v === 'object') {
      const day = (d) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '')
      if (day(v.from) || day(v.to)) out[opt.column] = { from: day(v.from), to: day(v.to) }
    } else if (opt.kind !== 'date' && typeof v === 'string' && v) {
      out[opt.column] = v
    }
  }
  return out
}

// Per-card note: which active filters didn't apply (card.skipped_filters), or that none did.
export function filterNote(card, filters, options = []) {
  const active = [...new Set(filters.map((f) => f.column))]
  if (!active.length || card.error) return null
  const skipped = Array.isArray(card.skipped_filters) ? [...new Set(card.skipped_filters)] : null
  if (skipped === null) return card.filtered ? null : 'Not affected by the current filters'
  if (active.every((c) => skipped.includes(c))) return 'Not affected by the current filters'
  if (!skipped.length) return null
  const names = skipped.map((c) => options.find((o) => o.column === c)?.label || c.split('.').pop())
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]
  return `${list} ${names.length > 1 ? "filters don't" : "filter doesn't"} apply here`
}

const FilterBar = ({ options, value, onChange }) => {
  if (!options?.length) return null
  const active = toFilters(value).length > 0
  const set = (column, v) => onChange({ ...value, [column]: v })

  return (
    <div className="flex flex-wrap items-end gap-3 bg-white rounded-2xl border border-gray-100 shadow-sm px-4 py-3">
      <FiFilter className="w-4 h-4 text-gray-400 mb-2" aria-hidden="true" />
      {options.map((opt) =>
        opt.kind === 'date' ? (
          <div key={opt.column} className="flex flex-col">
            <span className="text-[11px] font-medium text-gray-500 mb-0.5">{opt.label}</span>
            <div className="flex items-center gap-1">
              <input
                type="date"
                aria-label={`${opt.label} from`}
                className="border border-gray-300 rounded-md px-2 py-1 text-sm"
                min={opt.min?.slice(0, 10)}
                max={opt.max?.slice(0, 10)}
                value={value[opt.column]?.from || ''}
                onChange={(e) => set(opt.column, { ...value[opt.column], from: e.target.value })}
              />
              <span className="text-gray-400 text-xs">to</span>
              <input
                type="date"
                aria-label={`${opt.label} to`}
                className="border border-gray-300 rounded-md px-2 py-1 text-sm"
                min={opt.min?.slice(0, 10)}
                max={opt.max?.slice(0, 10)}
                value={value[opt.column]?.to || ''}
                onChange={(e) => set(opt.column, { ...value[opt.column], to: e.target.value })}
              />
            </div>
          </div>
        ) : (
          <label key={opt.column} className="flex flex-col">
            <span className="text-[11px] font-medium text-gray-500 mb-0.5">{opt.label}</span>
            <select
              className="border border-gray-300 rounded-md px-2 py-1 text-sm max-w-[14rem]"
              value={value[opt.column] || ''}
              onChange={(e) => set(opt.column, e.target.value)}
            >
              <option value="">All</option>
              {opt.options.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </label>
        ),
      )}
      {active && (
        <button
          type="button"
          onClick={() => onChange({})}
          className="mb-1 inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-800"
        >
          <FiX className="w-3.5 h-3.5" aria-hidden="true" /> Clear filters
        </button>
      )}
    </div>
  )
}

export default FilterBar
