// Pieces shared by the dataset pages (Dashboard, Analytics).
import { Link, NavLink, useSearchParams } from 'react-router-dom'
import { FiAlertCircle, FiBarChart2, FiHome, FiRefreshCw, FiX } from 'react-icons/fi'
import DatasetChat from './DatasetChat'

// `?f=...` of the current URL (the filters), to carry across the dataset pages; '' without filters.
export function filterSearch(searchParams) {
  const f = searchParams.get('f')
  return f ? `?${new URLSearchParams({ f })}` : ''
}

export const datasetPaths = (id) => ({
  dashboard: `/d/${id}`,
  analytics: `/d/${id}/analytics`,
})

// The initial load failed: "not found" (404) or an error with a retry.
export const LoadErrorPage = ({ error, onRetry, what = 'dashboard' }) => {
  const notFound = error.status === 404
  return (
    <div className="max-w-md mx-auto text-center py-20" role="alert">
      <h1 className="text-2xl font-bold text-gray-900 mb-2">{notFound ? 'Dataset not found' : 'Something went wrong'}</h1>
      <p className="text-gray-600 mb-6">
        {notFound
          ? `This link may be wrong, or the dataset was deleted after 30 days. Upload the file again to rebuild the ${what}.`
          : error.message}
      </p>
      <div className="flex items-center justify-center gap-3">
        {!notFound && (
          <button type="button" onClick={onRetry} className="btn btn-primary inline-flex items-center gap-2">
            <FiRefreshCw className="w-4 h-4" aria-hidden="true" /> Try again
          </button>
        )}
        <Link to="/" className={notFound ? 'btn btn-primary' : 'btn border border-gray-300 text-gray-700 hover:bg-gray-50'}>
          Upload a dataset
        </Link>
      </div>
    </div>
  )
}

// A refetch for new filters failed; the previous results stay on screen.
export const RefreshErrorBanner = ({ error, onRetry, what = 'the dashboard' }) => (
  <div role="alert" className="flex items-start sm:items-center justify-between gap-3 bg-red-50 border border-red-200 text-red-800 rounded-xl px-4 py-2.5 text-sm">
    <p className="flex items-start gap-2">
      <FiAlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" aria-hidden="true" />
      <span>
        Couldn&apos;t update {what} for these filters. {error.message} Showing the previous results.
      </span>
    </p>
    <button type="button" onClick={onRetry} className="flex-shrink-0 inline-flex items-center gap-1 text-xs font-semibold hover:underline">
      <FiRefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Retry
    </button>
  </div>
)

// The "Ask Data" panel, or a note when the server has no chatbot.
export const ChatPanel = ({ open, dataset, filters, theme, onClose }) => {
  if (!open) return null
  if (dataset.chat_enabled) return <DatasetChat datasetId={dataset.id} filters={filters} theme={theme} onClose={onClose} />
  return (
    <div role="status" className="fixed bottom-6 right-6 z-50 bg-white border border-gray-200 shadow-xl rounded-xl p-4 pr-10 text-sm text-gray-700 max-w-xs">
      The chatbot isn&apos;t available on this server right now.
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute top-2 right-2 p-1 rounded text-gray-400 hover:text-gray-700 hover:bg-gray-100"
      >
        <FiX className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  )
}

// Dashboard | Analytics switch under the header; keeps the filters.
export const ViewTabs = ({ datasetId, theme }) => {
  const [searchParams] = useSearchParams()
  const search = filterSearch(searchParams)
  const paths = datasetPaths(datasetId)
  const tabs = [
    { to: paths.dashboard, label: 'Dashboard', Icon: FiHome },
    { to: paths.analytics, label: 'Analytics', Icon: FiBarChart2 },
  ]
  return (
    <nav aria-label="Dataset views" className="flex">
      <div className="inline-flex items-center gap-1 bg-white border border-gray-100 shadow-sm rounded-xl p-1">
        {tabs.map(({ to, label, Icon }) => (
          <NavLink
            key={label}
            to={{ pathname: to, search }}
            end
            className={({ isActive }) =>
              `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 ${
                isActive ? 'text-white shadow-sm' : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
              }`
            }
            style={({ isActive }) => (isActive ? { background: theme.accentFrom } : undefined)}
          >
            <Icon className="w-4 h-4" aria-hidden="true" />
            {label}
          </NavLink>
        ))}
      </div>
    </nav>
  )
}
