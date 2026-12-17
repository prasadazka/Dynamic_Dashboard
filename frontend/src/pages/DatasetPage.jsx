import { useEffect } from 'react'
import { useParams } from 'react-router-dom'
import { useDispatch, useSelector } from 'react-redux'
import { getAnalytics, getDashboard } from '../api/datasets'
import { setChatOpen } from '../store/slices/uiSlice'
import { getTheme } from '../utils/domainTheme'
import useDatasetView from '../hooks/useDatasetView'
import DashboardHeader from '../components/dataset/DashboardHeader'
import FilterBar, { filterNote } from '../components/dataset/FilterBar'
import KpiCard from '../components/dataset/KpiCard'
import ChartCard from '../components/dataset/ChartCard'
import { ChatPanel, LoadErrorPage, RefreshErrorBanner, ViewTabs } from '../components/dataset/DatasetShell'

const Skeleton = () => (
  <div className="space-y-4 animate-pulse" role="status">
    <span className="sr-only">Loading dashboard…</span>
    <div className="h-28 bg-gray-200 rounded-2xl" />
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-24 bg-gray-200 rounded-2xl" />
      ))}
    </div>
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {[0, 1].map((i) => (
        <div key={i} className="h-72 bg-gray-200 rounded-2xl" />
      ))}
    </div>
  </div>
)

// Rendered with key={id} (see App.jsx), so all state here belongs to one dataset.
const DatasetPage = () => {
  const { id } = useParams()
  const dispatch = useDispatch()
  const chatOpen = useSelector((state) => state.ui.chatOpen)
  const view = useDatasetView(id, { fetchView: getDashboard, seedFromDashboard: true })
  const { dataset, options, shown, filters, filterState, changeFilters, viewError, refreshing } = view
  const ready = Boolean(dataset && shown)

  // Warm the Analytics tab: once the dashboard is on screen, ask for the unfiltered analytics in the
  // background, so the server computes and saves them, AI wording included, while the user looks at
  // the dashboard. The result is not used here; errors are ignored. `ready` turns true once per mount
  // (dataset and shown are never cleared), so this runs once. Leaving the page aborts the request,
  // but the server finishes and saves it anyway, and a request from the Analytics tab meanwhile waits
  // for that work instead of repeating it.
  useEffect(() => {
    if (!ready) return undefined
    const controller = new AbortController()
    getAnalytics(id, [], { signal: controller.signal }).catch(() => {})
    return () => controller.abort()
  }, [ready, id])

  if (view.loadError) return <LoadErrorPage error={view.loadError} onRetry={view.retryLoad} />
  if (!dataset || !shown) return <Skeleton />

  const dashboard = shown.data
  const theme = getTheme(dataset.domain)
  const currency = (card) => card.currency || null
  const note = (card) => filterNote(card, shown.filters, options)

  return (
    <div className="space-y-4">
      <DashboardHeader dataset={dataset} theme={theme} />
      <ViewTabs datasetId={dataset.id} theme={theme} />
      <FilterBar options={options} value={filterState} onChange={changeFilters} />

      {viewError && <RefreshErrorBanner error={viewError} onRetry={view.retryView} />}

      <div className={`space-y-4 transition-opacity ${refreshing ? 'opacity-60' : ''}`} aria-busy={refreshing}>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {dashboard.kpis.map((kpi, i) => (
            <KpiCard key={`${i}-${kpi.label}`} kpi={kpi} currency={currency(kpi)} filterNote={note(kpi)} />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {dashboard.charts.map((chart, i) => (
            <ChartCard key={`${i}-${chart.title}`} chart={chart} accent={theme.accentFrom} currency={currency(chart)} filterNote={note(chart)} />
          ))}
        </div>
      </div>

      <ChatPanel open={chatOpen} dataset={dataset} filters={filters} theme={theme} onClose={() => dispatch(setChatOpen(false))} />
    </div>
  )
}

export default DatasetPage
