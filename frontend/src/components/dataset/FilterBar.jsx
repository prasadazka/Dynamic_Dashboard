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
          <FiX className="w-3.5 h-3.5" /> Clear filters
        </button>
      )}
    </div>
  )
}

export default FilterBar
