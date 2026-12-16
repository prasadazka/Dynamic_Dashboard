import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useDispatch, useSelector } from 'react-redux'
import { getDashboard, getDataset } from '../api/datasets'
import { clearDataset, setChatOpen, setDataset } from '../store/slices/uiSlice'
import { getTheme } from '../utils/domainTheme'
import DashboardHeader from '../components/dataset/DashboardHeader'
import FilterBar, { toFilters } from '../components/dataset/FilterBar'
import KpiCard from '../components/dataset/KpiCard'
import ChartCard from '../components/dataset/ChartCard'
import DatasetChat from '../components/dataset/DatasetChat'

const Skeleton = () => (
  <div className="space-y-4 animate-pulse" aria-label="Loading dashboard">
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

const DatasetPage = () => {
  const { id } = useParams()
  const dispatch = useDispatch()
  const chatOpen = useSelector((state) => state.ui.chatOpen)
  const [dataset, setDatasetMeta] = useState(null)
  const [dashboard, setDashboard] = useState(null)
  const [filterState, setFilterState] = useState({})
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState(null)
  const filters = useMemo(() => toFilters(filterState), [filterState])
  const loadedKey = useRef(null) // filters of the dashboard on screen, as JSON

  useEffect(() => {
    let cancelled = false
    setDatasetMeta(null)
    setDashboard(null)
    setFilterState({})
    setError(null)
    Promise.all([getDataset(id), getDashboard(id)])
      .then(([meta, dash]) => {
        if (cancelled) return
        loadedKey.current = '[]'
        setDatasetMeta(meta)
        setDashboard(dash)
        dispatch(setDataset({ id: meta.id, domain: meta.domain }))
      })
      .catch((err) => !cancelled && setError(err))
    return () => {
      cancelled = true
    }
  }, [id, dispatch])

  useEffect(() => () => dispatch(clearDataset()), [dispatch])

  const filtersKey = JSON.stringify(filters)
  useEffect(() => {
    if (!dataset || filtersKey === loadedKey.current) return undefined
    let cancelled = false
    setRefreshing(true)
    getDashboard(id, filters)
      .then((dash) => {
        if (cancelled) return
        loadedKey.current = filtersKey
        setDashboard(dash)
      })
      .catch((err) => !cancelled && setError(err))
      .finally(() => !cancelled && setRefreshing(false))
    return () => {
      cancelled = true
    }
    // filtersKey stands in for filters (a new array on every render)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtersKey, dataset, id])

  if (error) {
    return (
      <div className="max-w-md mx-auto text-center py-20">
        <h1 className="text-2xl font-bold text-gray-900 mb-2">{error.status === 404 ? 'Dataset not found' : 'Something went wrong'}</h1>
        <p className="text-gray-600 mb-6">{error.message}</p>
        <Link to="/" className="btn btn-primary">
          Upload a dataset
        </Link>
      </div>
    )
  }
  if (!dataset || !dashboard) return <Skeleton />

  const theme = getTheme(dataset.domain)
  const filtersActive = filters.length > 0

  return (
    <div className="space-y-4">
      <DashboardHeader dataset={dataset} theme={theme} />
      <FilterBar options={dashboard.filters} value={filterState} onChange={setFilterState} />

      <div className={`space-y-4 transition-opacity ${refreshing ? 'opacity-60' : ''}`} aria-busy={refreshing}>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {dashboard.kpis.map((kpi) => (
            <KpiCard key={kpi.label} kpi={kpi} filtersActive={filtersActive} />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {dashboard.charts.map((chart) => (
            <ChartCard key={chart.title} chart={chart} accent={theme.accentFrom} filtersActive={filtersActive} />
          ))}
        </div>
      </div>

      {chatOpen && dataset.chat_enabled && (
        <DatasetChat datasetId={dataset.id} filters={filters} theme={theme} onClose={() => dispatch(setChatOpen(false))} />
      )}
      {chatOpen && !dataset.chat_enabled && (
        <div role="status" className="fixed bottom-6 right-6 z-50 bg-white border border-gray-200 shadow-xl rounded-xl p-4 text-sm text-gray-700 max-w-xs">
          The chatbot isn&apos;t available on this server right now.
        </div>
      )}
    </div>
  )
}

export default DatasetPage
