import { useEffect } from 'react'
import { FiBarChart2, FiGrid } from 'react-icons/fi'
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
import { DatasetPageSkeleton } from '../components/ui/Skeletons'
import { ChatPanel, LoadErrorPage, RefreshErrorBanner, ViewTabs } from '../components/dataset/DatasetShell'

const Heading = ({ Icon, title, count }) => (
  <div className="flex items-center gap-3">
    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-soft text-brand">
      <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
    </span>
    <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-text">
      {title}
      <span className="rounded-full bg-sunken px-2 py-0.5 text-[11px] font-semibold tabular-nums text-gray-600">{count}</span>
    </h2>
    <span className="h-px flex-1 bg-line-2" aria-hidden="true" />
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
  if (!dataset || !shown) return <DatasetPageSkeleton view="dashboard" />

  const dashboard = shown.data
  const theme = getTheme(dataset.domain)
  const currency = (card) => card.currency || null
  const note = (card) => filterNote(card, shown.filters, options)

  return (
    <div className="space-y-5">
      <DashboardHeader dataset={dataset} theme={theme} />
      <ViewTabs datasetId={dataset.id} theme={theme} />
      <FilterBar options={options} value={filterState} onChange={changeFilters} />

      {viewError && <RefreshErrorBanner error={viewError} onRetry={view.retryView} />}

      <div className={`space-y-8 transition-opacity ${refreshing ? 'opacity-60' : ''}`} aria-busy={refreshing}>
        {dashboard.kpis.length > 0 && (
          <section aria-label="Key metrics" className="space-y-4">
            <Heading Icon={FiGrid} title="Key metrics" count={dashboard.kpis.length} />
            <div className="grid grid-cols-2 gap-3 sm:gap-5 xl:grid-cols-4">
              {dashboard.kpis.map((kpi, i) => (
                <KpiCard key={`${i}-${kpi.label}`} index={i} kpi={kpi} currency={currency(kpi)} filterNote={note(kpi)} />
              ))}
            </div>
          </section>
        )}
        {dashboard.charts.length > 0 && (
          <section aria-label="Charts" className="space-y-4">
            <Heading Icon={FiBarChart2} title="Charts" count={dashboard.charts.length} />
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              {dashboard.charts.map((chart, i) => (
                <ChartCard key={`${i}-${chart.title}`} chart={chart} accent={theme.accentFrom} currency={currency(chart)} filterNote={note(chart)} />
              ))}
            </div>
          </section>
        )}
      </div>

      <ChatPanel open={chatOpen} dataset={dataset} filters={filters} theme={theme} onClose={() => dispatch(setChatOpen(false))} />
    </div>
  )
}

export default DatasetPage
