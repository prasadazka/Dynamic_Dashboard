import { useState } from 'react'
import { FiLink, FiAlertTriangle, FiCopy, FiCheck } from 'react-icons/fi'

const DashboardHeader = ({ dataset, theme }) => {
  const [copied, setCopied] = useState(null) // null | 'ok' | 'failed'
  const label = (name) => dataset.tables.find((t) => t.name === name)?.label || name
  const ThemeIcon = theme.Icon

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied('ok')
    } catch {
      setCopied('failed') // clipboard blocked: the URL is still in the address bar
    }
    setTimeout(() => setCopied(null), 3000)
  }

  return (
    <div className="relative overflow-hidden rounded-2xl border border-line bg-white shadow-card">
      {/* soft brand wash behind the title */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-brand-soft/70 via-white to-white" aria-hidden="true" />

      <div className="relative p-5 md:p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-4 min-w-0">
            <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl bg-brand text-white shadow-card">
              <ThemeIcon className="w-6 h-6" strokeWidth={1.75} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <span className="inline-flex items-center rounded-full bg-brand-soft px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-brand-ink">
                {dataset.domain}
              </span>
              <h1 className="mt-1.5 break-words text-xl leading-tight sm:truncate font-bold tracking-tight text-text md:text-[26px]">{dataset.title}</h1>
              {dataset.summary && <p className="mt-1 text-sm text-gray-600">{dataset.summary}</p>}
            </div>
          </div>
          <div className="flex flex-shrink-0 flex-col items-end gap-1">
            <button
              type="button"
              onClick={copyLink}
              aria-label="Copy link" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-2 bg-white px-2.5 text-[13px] sm:px-3 font-semibold text-gray-700 transition-colors hover:bg-sunken focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              {copied === 'ok' ? <FiCheck className="w-4 h-4 text-ok" aria-hidden="true" /> : <FiCopy className="w-4 h-4" aria-hidden="true" />}
              <span className="hidden sm:inline">{copied === 'ok' ? 'Copied' : 'Copy link'}</span>
            </button>
            <span role="status" className={copied === 'failed' ? 'max-w-[12rem] text-right text-[11px] text-red-700' : 'sr-only'}>
              {copied === 'failed' ? "Couldn't copy. Copy the address from the address bar instead." : copied === 'ok' ? 'Link copied' : ''}
            </span>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2 text-xs text-gray-600">
          {dataset.tables.map((t) => (
            <span key={t.name} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-canvas px-3 py-1" title={t.source}>
              <span className="font-medium text-gray-800">{t.label}</span>
              <span className="text-faint" aria-hidden="true">·</span>
              <span className="tabular-nums">{t.rows.toLocaleString()} rows</span>
            </span>
          ))}
        </div>

        {dataset.links.length > 0 && (
          <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600">
            <FiLink className="w-3.5 h-3.5 text-gray-400" aria-hidden="true" />
            <span className="text-gray-500">Linked:</span>
            {dataset.links.map((l, i) => (
              <span key={`${i}-${l.from_table}.${l.from_column}`}>
                {label(l.from_table)}.{l.from_column} → {label(l.to_table)}
              </span>
            ))}
          </p>
        )}

        {dataset.warnings.length > 0 && (
          <div className="mt-3 space-y-0.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {dataset.warnings.map((w, i) => (
              <p key={`${i}-${w}`} className="flex items-start gap-1.5">
                <FiAlertTriangle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" aria-hidden="true" />
                {w}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export default DashboardHeader
