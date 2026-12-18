import { FiFilter, FiX } from 'react-icons/fi'
import DatePicker from '../ui/DatePicker'
import Select from '../ui/Select'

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
    <div className="grid grid-cols-2 items-end gap-x-3 gap-y-3 rounded-2xl border border-line bg-white px-4 py-4 shadow-card sm:flex sm:flex-wrap sm:gap-x-4 sm:px-5">
      <div className="col-span-2 flex items-center gap-2 text-[13px] font-semibold text-text sm:col-span-1 sm:mb-1.5 sm:mr-1">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-soft text-brand">
          <FiFilter className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
        </span>
        Filters
      </div>
      {options.map((opt) =>
        opt.kind === 'date' ? (
          <div key={opt.column} className="col-span-2 flex flex-col sm:col-span-1">
            <span className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">{opt.label}</span>
            <div className="flex items-center gap-1">
              <DatePicker
                aria-label={`${opt.label} from`}
                placeholder="From date"
                min={opt.min?.slice(0,10)}
                max={opt.max?.slice(0,10)}
                value={value[opt.column]?.from || ''}
                onChange={(v) => set(opt.column, { ...value[opt.column], from: v })}
              />
              <span className="text-gray-400 text-xs">to</span>
              <DatePicker
                aria-label={`${opt.label} to`}
                placeholder="To date"
                min={opt.min?.slice(0,10)}
                max={opt.max?.slice(0,10)}
                value={value[opt.column]?.to || ''}
                onChange={(v) => set(opt.column, { ...value[opt.column], to: v })}
              />
            </div>
          </div>
        ) : (
          <div key={opt.column} className="flex min-w-0 flex-col sm:w-52 sm:max-w-full">
            <span className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">{opt.label}</span>
            <Select
              aria-label={opt.label}
              value={value[opt.column] || ''}
              onChange={(v) => set(opt.column, v)}
              highlight={Boolean(value[opt.column])}
              placeholder="All"
              options={[{ value: '', label: 'All' }, ...opt.options.map((o) => ({ value: o, label: String(o) }))]}
            />
          </div>
        ),
      )}
      {active && (
        <button
          type="button"
          onClick={() => onChange({})}
          className="col-span-2 inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs sm:col-span-1 sm:mb-1.5 sm:justify-start font-semibold text-brand hover:bg-brand-soft"
        >
          <FiX className="w-3.5 h-3.5" aria-hidden="true" /> Clear filters
        </button>
      )}
    </div>
  )
}

export default FilterBar
