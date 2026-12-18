import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useDispatch, useSelector } from 'react-redux'
import { FiAlertCircle, FiBarChart2, FiCompass, FiDatabase, FiLayers, FiRefreshCw, FiSliders, FiTrendingUp, FiZap } from 'react-icons/fi'
import { getAnalytics } from '../api/datasets'
import { setChatOpen } from '../store/slices/uiSlice'
import { getTheme } from '../utils/domainTheme'
import { formatDate } from '../utils/format'
import useDatasetView from '../hooks/useDatasetView'
import DashboardHeader from '../components/dataset/DashboardHeader'
import FilterBar, { filterNote } from '../components/dataset/FilterBar'
import { AnalyticsBodySkeleton, DatasetPageSkeleton } from '../components/ui/Skeletons'
import { ChatPanel, LoadErrorPage, RefreshErrorBanner, ViewTabs } from '../components/dataset/DatasetShell'
import InsightsSection from '../components/analytics/InsightsSection'
import TrendsSection from '../components/analytics/TrendsSection'
import DriversSection from '../components/analytics/DriversSection'
import ComparisonsSection from '../components/analytics/ComparisonsSection'
import ExploreSection from '../components/analytics/ExploreSection'
import ProfileSection from '../components/analytics/ProfileSection'

// The first analytics request failed: nothing to show yet.
const ViewError = ({ error, onRetry }) => (
  <div role="alert" className="rounded-2xl border border-red-200 bg-white p-6 text-center shadow-card">
    <FiAlertCircle className="mx-auto h-6 w-6 text-red-600" aria-hidden="true" />
    <h2 className="mt-2 text-base font-semibold text-gray-900">Couldn&apos;t analyse this data</h2>
    <p className="mt-1 text-sm text-gray-600">{error.message}</p>
    <button type="button" onClick={onRetry} className="btn btn-primary mt-4 inline-flex items-center gap-2">
      <FiRefreshCw className="h-4 w-4" aria-hidden="true" /> Try again
    </button>
  </div>
)

// In the All view each section sits in its own panel, so it's clear where one ends and the next begins.
const ANALYSIS_SECTIONS = [
  { key: 'insights', render: ({ analytics, note }) => <InsightsSection analytics={analytics} filterNote={note} /> },
  { key: 'trends', render: ({ analytics, accent }) => <TrendsSection analytics={analytics} accent={accent} /> },
  { key: 'drivers', render: ({ analytics }) => <DriversSection analytics={analytics} /> },
  { key: 'comparisons', render: ({ analytics, accent }) => <ComparisonsSection analytics={analytics} accent={accent} /> },
]
const SPY_KEYS = ['insights', 'trends', 'drivers', 'comparisons', 'explore', 'profile']
const PANEL = 'empty:hidden rounded-3xl border border-line-2 bg-white/60 p-5 shadow-card md:p-8'

// One section at a time, instead of one very long page.
const SECTIONS = [
  { key: 'all', label: 'All', Icon: FiLayers, needsAnalytics: true },
  { key: 'insights', label: 'Insights', Icon: FiZap, needsAnalytics: true },
  { key: 'trends', label: 'Trends', Icon: FiTrendingUp, needsAnalytics: true },
  { key: 'drivers', label: 'Drivers', Icon: FiBarChart2, needsAnalytics: true },
  { key: 'comparisons', label: 'Comparisons', Icon: FiCompass, needsAnalytics: true },
  { key: 'explore', label: 'Explore', Icon: FiSliders, needsAnalytics: false },
  { key: 'profile', label: 'Data profile', Icon: FiDatabase, needsAnalytics: false },
]

// Rendered with key={id} (see App.jsx), so all state here belongs to one dataset.
const AnalyticsPage = () => {
  const { id } = useParams()
  const dispatch = useDispatch()
  const chatOpen = useSelector((state) => state.ui.chatOpen)
  const view = useDatasetView(id, { fetchView: getAnalytics })
  const { dataset, options, shown, filters, filterState, changeFilters, viewError, refreshing } = view
  const [active, setActive] = useState('all')
  // Explore and the profile are mounted on first visit and then kept (hidden), so their choices survive a tab switch.
  const rootRef = useRef(null)
  const [spy, setSpy] = useState(null) // the section in view while scrolling the All view
  const [visited, setVisited] = useState(() => new Set(['all', 'insights', 'trends', 'drivers', 'comparisons', 'explore', 'profile']))

  // Scroll-spy for the All view: the last section whose top has passed just under the sticky tab bar.
  useEffect(() => {
    if (active !== 'all') return undefined
    const scroller = rootRef.current?.closest('main')
    if (!scroller) return undefined
    let frame = 0
    const update = () => {
      frame = 0
      const line = scroller.getBoundingClientRect().top + 150
      let found = null
      for (const key of SPY_KEYS) {
        const el = document.getElementById(key)
        if (el && el.offsetParent !== null && el.getBoundingClientRect().top <= line) found = key
      }
      setSpy(found)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    scroller.addEventListener('scroll', onScroll, { passive: true })
    update()
    return () => {
      scroller.removeEventListener('scroll', onScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [active, Boolean(dataset), Boolean(shown)])

  if (view.loadError) return <LoadErrorPage error={view.loadError} onRetry={view.retryLoad} what="analytics" />
  if (!dataset) return <DatasetPageSkeleton view="analytics" />

  const theme = getTheme(dataset.domain)
  const accent = theme.accentFrom
  const analytics = shown?.data
  const note = analytics ? filterNote(analytics, shown.filters, options) : null
  const hasDrivers = (analytics?.drivers || []).some((d) => d.items?.length)
  const hasExplore = Boolean(dataset.explore?.measures?.length && dataset.explore?.groups?.length)
  const tabs = SECTIONS.filter(({ key }) => (key !== 'drivers' || !analytics || hasDrivers) && (key !== 'explore' || hasExplore))
  const sectionTabs = tabs.filter((t) => t.key !== 'all')
  const allMode = active === 'all'
  const current = allMode ? 'all' : sectionTabs.some((t) => t.key === active) ? active : sectionTabs[0].key
  const generated = analytics?.generated_at ? formatDate(analytics.generated_at.slice(0, 10)) : null
  const currentNeedsAnalytics = SECTIONS.find((s) => s.key === current)?.needsAnalytics

  const choose = (key) => {
    if (key === 'all') {
      showAll()
      document.querySelector('main')?.scrollTo({ top: 0 })
      return
    }
    setActive(key)
    setVisited((v) => new Set(v).add(key))
  }
  // All: every section on one page; any other tab shows just that section.
  const showAll = () => {
    setActive('all')
    setSpy(null)
    setVisited((v) => new Set(v).add('explore').add('profile'))
  }
  const onTabKey = (e, i) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const next = tabs[(i + step + tabs.length) % tabs.length]
    choose(next.key)
    document.getElementById(`tab-${next.key}`)?.focus()
  }

  return (
    <div ref={rootRef} className="space-y-5">
      <DashboardHeader dataset={dataset} theme={theme} />
      <ViewTabs datasetId={dataset.id} theme={theme} />
      <FilterBar options={options} value={filterState} onChange={changeFilters} />

      {/* section switcher, kept in view while scrolling */}
      <div className="sticky top-0 z-20 -mx-4 bg-canvas/90 px-4 py-3 backdrop-blur md:-mx-8 md:px-8">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <div role="tablist" aria-label="Analytics sections" className="flex max-w-full gap-1.5 overflow-x-auto pb-0.5">
            {tabs.map(({ key, label, Icon }, i) => {
              const on = key === current
              const inView = current === 'all' && key === spy // the section on screen while scrolling the All view
              return (
                <button
                  key={key}
                  id={`tab-${key}`}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  aria-current={inView ? 'location' : undefined}
                  aria-controls={`panel-${key}`}
                  tabIndex={on ? 0 : -1}
                  onClick={() => choose(key)}
                  onKeyDown={(e) => onTabKey(e, i)}
                  className={`inline-flex h-9 flex-shrink-0 items-center gap-2 rounded-full px-4 text-[13px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 ${
                    on
                      ? 'bg-brand text-white shadow-card'
                      : inView
                        ? 'border border-brand bg-brand-soft text-brand-ink'
                        : 'border border-line-2 bg-white text-gray-600 hover:border-brand hover:text-brand-ink'
                  }`}
                >
                  <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  {label}
                </button>
              )
            })}
          </div>
        </div>
        {analytics && (analytics.base || generated) && (
          <p className="mt-1.5 text-[12px] text-gray-500">
            {analytics.base && `Based on ${analytics.base.label}${typeof analytics.base.rows === 'number' ? ` (${analytics.base.rows.toLocaleString()} rows)` : ''}`}
            {analytics.base && generated && ' · '}
            {generated && `computed ${generated}`}
          </p>
        )}
      </div>

      {viewError && analytics && <RefreshErrorBanner error={viewError} onRetry={view.retryView} what="the analytics" />}

      {/* sections that need the analytics result */}
      {currentNeedsAnalytics && !analytics && viewError && <ViewError error={viewError} onRetry={view.retryView} />}
      {currentNeedsAnalytics && !analytics && !viewError && (
        <>
          <AnalyticsBodySkeleton withTabs={false} />
          <p className="text-center text-sm text-gray-500" aria-live="polite">
            Analysing your data… the first time can take up to 20 seconds.
          </p>
        </>
      )}
      {/* Once opened, a section stays mounted (hidden when not shown), so switching tabs is instant. */}
      {analytics && (
        <div
          className={`${current === 'all' ? 'space-y-10' : ''} transition-opacity ${refreshing ? 'opacity-60' : ''}`}
          aria-busy={refreshing}
        >
          {ANALYSIS_SECTIONS.map(({ key, render }) =>
            visited.has(key) || current === 'all' || current === key ? (
              <div
                key={key}
                role="tabpanel"
                id={`panel-${key}`}
                aria-labelledby={`tab-${key}`}
                className={current === key ? '' : current === 'all' ? PANEL : 'hidden'}
              >
                {render({ analytics, accent, note })}
              </div>
            ) : null,
          )}
        </div>
      )}

      {/* Explore and the profile don't depend on the analytics result. */}
      {visited.has('explore') && hasExplore && (
        <div role="tabpanel" id="panel-explore" aria-labelledby="tab-explore" className={current === 'explore' ? '' : current === 'all' ? `${PANEL} !mt-10` : 'hidden'}>
          <ExploreSection dataset={dataset} filters={filters} options={options} accent={accent} />
        </div>
      )}
      {visited.has('profile') && (
        <div role="tabpanel" id="panel-profile" aria-labelledby="tab-profile" className={current === 'profile' ? '' : current === 'all' ? `${PANEL} !mt-10` : 'hidden'}>
          <ProfileSection dataset={dataset} />
        </div>
      )}

      <ChatPanel open={chatOpen} dataset={dataset} filters={filters} theme={theme} onClose={() => dispatch(setChatOpen(false))} />
    </div>
  )
}

export default AnalyticsPage
