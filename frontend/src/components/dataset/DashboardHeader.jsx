import { useState } from 'react'
import { FiLink, FiAlertTriangle, FiCopy, FiCheck } from 'react-icons/fi'

const DashboardHeader = ({ dataset, theme }) => {
  const [copied, setCopied] = useState(false)
  const label = (name) => dataset.tables.find((t) => t.name === name)?.label || name
  const ThemeIcon = theme.Icon

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      /* clipboard blocked: the URL is still in the address bar */
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="h-11 w-11 flex-shrink-0 rounded-xl text-white flex items-center justify-center" style={{ background: theme.accentFrom }}>
            <ThemeIcon className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: theme.accentTo }}>
              {dataset.domain}
            </p>
            <h1 className="text-xl md:text-2xl font-bold text-gray-900 truncate">{dataset.title}</h1>
            {dataset.summary && <p className="text-sm text-gray-600 mt-1">{dataset.summary}</p>}
          </div>
        </div>
        <button
          type="button"
          onClick={copyLink}
          className="flex-shrink-0 inline-flex items-center gap-1.5 text-xs font-medium text-gray-600 border border-gray-200 rounded-lg px-3 py-1.5 hover:bg-gray-50"
        >
          {copied ? <FiCheck className="w-3.5 h-3.5" /> : <FiCopy className="w-3.5 h-3.5" />}
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2 text-xs text-gray-600">
        {dataset.tables.map((t) => (
          <span key={t.name} className="bg-gray-100 rounded-full px-2.5 py-1" title={t.source}>
            {t.label} · {t.rows.toLocaleString()} rows
          </span>
        ))}
      </div>

      {dataset.links.length > 0 && (
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600">
          <FiLink className="w-3.5 h-3.5 text-gray-400" aria-hidden="true" />
          <span className="text-gray-500">Linked:</span>
          {dataset.links.map((l) => (
            <span key={`${l.from_table}.${l.from_column}`}>
              {label(l.from_table)}.{l.from_column} → {label(l.to_table)}
            </span>
          ))}
        </p>
      )}

      {dataset.warnings.length > 0 && (
        <div className="mt-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 space-y-0.5">
          {dataset.warnings.map((w) => (
            <p key={w} className="flex items-start gap-1.5">
              <FiAlertTriangle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" aria-hidden="true" />
              {w}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}

export default DashboardHeader
