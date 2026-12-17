import { useParams } from 'react-router-dom'
import { useDispatch, useSelector } from 'react-redux'
import { FiAlertCircle, FiRefreshCw } from 'react-icons/fi'
import { getAnalytics } from '../api/datasets'
import { setChatOpen } from '../store/slices/uiSlice'
import { getTheme } from '../utils/domainTheme'
import { formatDate } from '../utils/format'
import useDatasetView from '../hooks/useDatasetView'
import DashboardHeader from '../components/dataset/DashboardHeader'
import FilterBar, { filterNote } from '../components/dataset/FilterBar'
import { ChatPanel, LoadErrorPage, RefreshErrorBanner, ViewTabs } from '../components/dataset/DatasetShell'
import InsightsSection from '../components/analytics/InsightsSection'
import TrendsSection from '../components/analytics/TrendsSection'
import DriversSection from '../components/analytics/DriversSection'
import ComparisonsSection from '../components/analytics/ComparisonsSection'
import ExploreSection from '../components/analytics/ExploreSection'
import ProfileSection from '../components/analytics/ProfileSection'

const SectionsSkeleton = () => (
  <div className="space-y-4 animate-pulse" role="status">
    <span className="sr-only">Analysing the data…</span>
    <div className="h-6 w-40 bg-gray-200 rounded" />
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-24 bg-gray-200 rounded-2xl" />
      ))}
    </div>
    <div className="h-6 w-28 bg-gray-200 rounded" />
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {[0, 1].map((i) => (
        <div key={i} className="h-80 bg-gray-200 rounded-2xl" />
      ))}
    </div>
  </div>
)

const PageSkeleton = () => (
  <div className="space-y-4 animate-pulse" role="status">
    <span className="sr-only">Loading analytics…</span>
    <div className="h-28 bg-gray-200 rounded-2xl" />
    <div className="h-10 w-60 bg-gray-200 rounded-xl" />
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-24 bg-gray-200 rounded-2xl" />
      ))}
    </div>
  </div>
)

// The first analytics request failed: nothing to show yet.
const ViewError = ({ error, onRetry }) => (
  <div role="alert" className="bg-white rounded-2xl border border-red-200 shadow-sm p-6 text-center">
    <FiAlertCircle className="w-6 h-6 mx-auto text-red-600" aria-hidden="true" />
    <h2 className="mt-2 text-base font-semibold text-gray-900">Couldn&apos;t analyse this data</h2>
    <p className="mt-1 text-sm text-gray-600">{error.message}</p>
    <button type="button" onClick={onRetry} className="btn btn-primary mt-4 inline-flex items-center gap-2">
      <FiRefreshCw className="w-4 h-4" aria-hidden="true" /> Try again
    </button>
  </div>
)

const SECTION_LINKS = [
  ['insights', 'Insights'],
  ['trends', 'Trends'],
  ['drivers', 'Drivers'],
  ['comparisons', 'Comparisons'],
  ['explore', 'Explore'],
  ['profile', 'Data profile'],
]

// Rendered with key={id} (see App.jsx), so all state here belongs to one dataset.
const AnalyticsPage = () => {
  const { id } = useParams()
  const dispatch = useDispatch()
  const chatOpen = useSelector((state) => state.ui.chatOpen)
  const view = useDatasetView(id, { fetchView: getAnalytics })
  const { dataset, options, shown, filters, filterState, changeFilters, viewError, refreshing } = view

  if (view.loadError) return <LoadErrorPage error={view.loadError} onRetry={view.retryLoad} what="analytics" />
  if (!dataset) return <PageSkeleton />

  const theme = getTheme(dataset.domain)
  const accent = theme.accentFrom
  const analytics = shown?.data
  const note = analytics ? filterNote(analytics, shown.filters, options) : null
  const hasDrivers = (analytics?.drivers || []).some((d) => d.items?.length)
  const hasExplore = Boolean(dataset.explore?.measures?.length && dataset.explore?.groups?.length)
  const links = SECTION_LINKS.filter(([key]) => (key !== 'drivers' || hasDrivers) && (key !== 'explore' || hasExplore))
  const generated = analytics?.generated_at ? formatDate(analytics.generated_at.slice(0, 10)) : null

  return (
    <div className="space-y-4">
      <DashboardHeader dataset={dataset} theme={theme} />
      <ViewTabs datasetId={dataset.id} theme={theme} />
      <FilterBar options={options} value={filterState} onChange={changeFilters} />

      {!analytics && viewError && <ViewError error={viewError} onRetry={view.retryView} />}
      {!analytics && !viewError && (
        <>
          <SectionsSkeleton />
          <p className="text-sm text-gray-500 text-center" aria-live="polite">
            Analysing your data… the first time can take up to 20 seconds.
          </p>
        </>
      )}

      {analytics && (
        <>
          {viewError && <RefreshErrorBanner error={viewError} onRetry={view.retryView} what="the analytics" />}

          <nav aria-label="Analytics sections" className="flex flex-wrap items-center gap-x-1 gap-y-1 text-xs">
            <span className="text-gray-500 mr-1">Jump to:</span>
            {links.map(([key, label]) => (
              <a
                key={key}
                href={`#${key}`}
                onClick={(e) => {
                  // Scroll without putting a #hash into the shareable URL.
                  const target = document.getElementById(key)
                  if (!target) return
                  e.preventDefault()
                  target.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  target.querySelector('h2')?.focus({ preventScroll: true })
                }}
                className="rounded-full px-2.5 py-1 text-gray-600 bg-white border border-gray-200 hover:bg-gray-50 hover:text-gray-900">
                {label}
              </a>
            ))}
            {(analytics.base || generated) && (
              <span className="ml-auto text-[11px] text-gray-400">
                {analytics.base && `Based on ${analytics.base.label}${typeof analytics.base.rows === 'number' ? ` (${analytics.base.rows.toLocaleString()} rows)` : ''}`}
                {analytics.base && generated && ' · '}
                {generated && `computed ${generated}`}
              </span>
            )}
          </nav>

          <div className={`space-y-8 transition-opacity ${refreshing ? 'opacity-60' : ''}`} aria-busy={refreshing}>
            <InsightsSection analytics={analytics} filterNote={note} />
            <TrendsSection analytics={analytics} accent={accent} />
            <DriversSection analytics={analytics} />
            <ComparisonsSection analytics={analytics} accent={accent} />
          </div>
        </>
      )}

      {/* Explore and the profile don't depend on the analytics result. */}
      <div className="space-y-8 pt-4">
        <ExploreSection dataset={dataset} filters={filters} options={options} accent={accent} />
        <ProfileSection dataset={dataset} />
      </div>

      <ChatPanel open={chatOpen} dataset={dataset} filters={filters} theme={theme} onClose={() => dispatch(setChatOpen(false))} />
    </div>
  )
}

export default AnalyticsPage
