import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useDispatch, useSelector } from 'react-redux'
import { FiAlertCircle, FiRefreshCw, FiX } from 'react-icons/fi'
import { getDashboard, getDataset } from '../api/datasets'
import { setChatOpen, setDataset } from '../store/slices/uiSlice'
import { getTheme } from '../utils/domainTheme'
import DashboardHeader from '../components/dataset/DashboardHeader'
import FilterBar, { filterNote, sanitizeFilterState, toFilters } from '../components/dataset/FilterBar'
import KpiCard from '../components/dataset/KpiCard'
import ChartCard from '../components/dataset/ChartCard'
import DatasetChat from '../components/dataset/DatasetChat'

const DEBOUNCE_MS = 300
const isAbort = (err) => err?.name === 'AbortError'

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

function useDebounced(value, ms) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return debounced
}

const parseJson = (text) => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

// Rendered with key={id} (see App.jsx), so all state here belongs to one dataset.
const DatasetPage = () => {
  const { id } = useParams()
  const dispatch = useDispatch()
  const chatOpen = useSelector((state) => state.ui.chatOpen)
  const [searchParams, setSearchParams] = useSearchParams()
  const [dataset, setDatasetMeta] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [shown, setShown] = useState(null) // the dashboard on screen: {key, filters, dashboard}
  const [refreshError, setRefreshError] = useState(null) // {key, error} of a failed filter refetch
  const [retryCount, setRetryCount] = useState(0)
  const lastPush = useRef(0)

  // Initial load: metadata and the unfiltered dashboard (which also lists the filter options).
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setLoadError(null)
    Promise.all([getDataset(id, { signal }), getDashboard(id, [], { signal })])
      .then(([meta, dash]) => {
        setDatasetMeta(meta)
        setShown({ key: '[]', filters: [], dashboard: dash })
        dispatch(setDataset({ id: meta.id, domain: meta.domain }))
      })
      .catch((err) => !isAbort(err) && setLoadError(err))
    return () => controller.abort()
  }, [id, dispatch, loadAttempt])

  // Leaving the page closes the chat; the sidebar keeps linking to this dataset.
  useEffect(() => () => dispatch(setChatOpen(false)), [dispatch])

  // Filters live in the URL (?f=<json>), so reload, shared links and Back reproduce the view.
  const options = shown?.dashboard.filters
  const rawFilters = searchParams.get('f')
  const filterState = useMemo(() => sanitizeFilterState(parseJson(rawFilters || '{}'), options || []), [rawFilters, options])
  const filters = useMemo(() => toFilters(filterState), [filterState])
  const key = JSON.stringify(filters)
  const debouncedKey = useDebounced(key, DEBOUNCE_MS)

  const changeFilters = (next) => {
    const clean = sanitizeFilterState(next, options || [])
    const params = new URLSearchParams(searchParams)
    if (Object.keys(clean).length) params.set('f', JSON.stringify(clean))
    else params.delete('f')
    // Quick successive edits (typing a date) share one history entry.
    const now = Date.now()
    setSearchParams(params, { replace: now - lastPush.current < 1000 })
    lastPush.current = now
  }

  const shownKey = shown?.key
  useEffect(() => {
    if (shownKey === undefined || debouncedKey === shownKey) return undefined
    const controller = new AbortController()
    const requested = JSON.parse(debouncedKey)
    setRefreshError(null)
    getDashboard(id, requested, { signal: controller.signal })
      .then((dash) => setShown({ key: debouncedKey, filters: requested, dashboard: dash }))
      .catch((err) => !isAbort(err) && setRefreshError({ key: debouncedKey, error: err }))
    return () => controller.abort()
  }, [debouncedKey, shownKey, id, retryCount])

  if (loadError) {
    const notFound = loadError.status === 404
    return (
      <div className="max-w-md mx-auto text-center py-20" role="alert">
        <h1 className="text-2xl font-bold text-gray-900 mb-2">{notFound ? 'Dataset not found' : 'Something went wrong'}</h1>
        <p className="text-gray-600 mb-6">
          {notFound
            ? 'This link may be wrong, or the dataset was deleted after 30 days. Upload the file again to rebuild the dashboard.'
            : loadError.message}
        </p>
        <div className="flex items-center justify-center gap-3">
          {!notFound && (
            <button type="button" onClick={() => setLoadAttempt((n) => n + 1)} className="btn btn-primary inline-flex items-center gap-2">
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
  if (!dataset || !shown) return <Skeleton />

  const { dashboard } = shown
  const theme = getTheme(dataset.domain)
  const failed = refreshError && refreshError.key === key ? refreshError.error : null
  // Derived, so it always clears: dim only while the filters on screen differ from the ones asked for.
  const refreshing = key !== shown.key && !failed
  const currency = (card) => card.currency || null
  const note = (card) => filterNote(card, shown.filters, options)

  return (
    <div className="space-y-4">
      <DashboardHeader dataset={dataset} theme={theme} />
      <FilterBar options={options} value={filterState} onChange={changeFilters} />

      {failed && (
        <div role="alert" className="flex items-start sm:items-center justify-between gap-3 bg-red-50 border border-red-200 text-red-800 rounded-xl px-4 py-2.5 text-sm">
          <p className="flex items-start gap-2">
            <FiAlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" aria-hidden="true" />
            <span>
              Couldn&apos;t update the dashboard for these filters. {failed.message} Showing the previous results.
            </span>
          </p>
          <button
            type="button"
            onClick={() => {
              setRefreshError(null)
              setRetryCount((n) => n + 1)
            }}
            className="flex-shrink-0 inline-flex items-center gap-1 text-xs font-semibold hover:underline"
          >
            <FiRefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Retry
          </button>
        </div>
      )}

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

      {chatOpen && dataset.chat_enabled && (
        <DatasetChat datasetId={dataset.id} filters={filters} theme={theme} onClose={() => dispatch(setChatOpen(false))} />
      )}
      {chatOpen && !dataset.chat_enabled && (
        <div role="status" className="fixed bottom-6 right-6 z-50 bg-white border border-gray-200 shadow-xl rounded-xl p-4 pr-10 text-sm text-gray-700 max-w-xs">
          The chatbot isn&apos;t available on this server right now.
          <button
            type="button"
            aria-label="Close"
            onClick={() => dispatch(setChatOpen(false))}
            className="absolute top-2 right-2 p-1 rounded text-gray-400 hover:text-gray-700 hover:bg-gray-100"
          >
            <FiX className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  )
}

export default DatasetPage
