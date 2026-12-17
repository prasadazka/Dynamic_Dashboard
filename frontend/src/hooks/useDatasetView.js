import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useDispatch } from 'react-redux'
import { getDashboard, getDataset } from '../api/datasets'
import { setChatOpen, setDataset } from '../store/slices/uiSlice'
import { sanitizeFilterState, toFilters } from '../components/dataset/FilterBar'

const DEBOUNCE_MS = 300
const isAbort = (err) => err?.name === 'AbortError'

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

/**
 * The state shared by the dataset pages (Dashboard, Analytics): the dataset metadata, the filter
 * options, the filters in the URL (?f=<json>) and one "view" fetched for those filters.
 *
 * - Initial load: GET /api/datasets/{id} and the unfiltered GET /dashboard, which lists the filter
 *   options. A failure here is `loadError` (the page shows "not found" or "something went wrong").
 * - `fetchView(id, filters, {signal})` loads the page's own data. Keep it stable (a module function).
 *   With `seedFromDashboard`, the unfiltered dashboard is the first view (the Dashboard page);
 *   otherwise the first view is fetched as soon as the options are known, with the URL's filters.
 * - Filter changes refetch after a short debounce; a superseded request is aborted. While the view on
 *   screen is for other filters, `refreshing` is true; a failed refetch is `viewError` (for the
 *   filters asked for) and `retryView()` tries again. The previous view stays in `shown`.
 *
 * Use it in a component rendered with key={id}, so all state belongs to one dataset.
 */
export default function useDatasetView(id, { fetchView, seedFromDashboard = false }) {
  const dispatch = useDispatch()
  const [searchParams, setSearchParams] = useSearchParams()
  const [dataset, setDatasetMeta] = useState(null)
  const [options, setOptions] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [shown, setShown] = useState(null) // the view on screen: {key, filters, data}
  const [refreshError, setRefreshError] = useState(null) // {key, error} of a failed fetch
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
        setOptions(dash.filters || [])
        if (seedFromDashboard) setShown({ key: '[]', filters: [], data: dash })
        dispatch(setDataset({ id: meta.id, domain: meta.domain }))
      })
      .catch((err) => !isAbort(err) && setLoadError(err))
    return () => controller.abort()
  }, [id, dispatch, loadAttempt, seedFromDashboard])

  // Leaving the page closes the chat; the sidebar keeps linking to this dataset.
  useEffect(() => () => dispatch(setChatOpen(false)), [dispatch])

  // Filters live in the URL (?f=<json>), so reload, shared links and Back reproduce the view.
  const rawFilters = searchParams.get('f')
  const filterState = useMemo(() => sanitizeFilterState(parseJson(rawFilters || '{}'), options || []), [rawFilters, options])
  const filters = useMemo(() => toFilters(filterState), [filterState])
  const key = JSON.stringify(filters)
  // Before the first view there is nothing to keep on screen: no debounce, so that the first fetch
  // (made with `key` directly, below) isn't followed by one for a stale debounced value.
  const debouncedKey = useDebounced(key, shown ? DEBOUNCE_MS : 0)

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
  const wantedKey = shown ? debouncedKey : key
  const ready = options !== null
  useEffect(() => {
    if (!ready || wantedKey === shownKey) return undefined
    const controller = new AbortController()
    const requested = JSON.parse(wantedKey)
    setRefreshError(null)
    fetchView(id, requested, { signal: controller.signal })
      .then((data) => setShown({ key: wantedKey, filters: requested, data }))
      .catch((err) => !isAbort(err) && setRefreshError({ key: wantedKey, error: err }))
    return () => controller.abort()
  }, [ready, wantedKey, shownKey, id, retryCount, fetchView])

  const viewError = refreshError && refreshError.key === key ? refreshError.error : null
  return {
    dataset,
    options,
    loadError,
    retryLoad: () => setLoadAttempt((n) => n + 1),
    filterState,
    filters,
    changeFilters,
    shown,
    viewError,
    // Derived, so it always clears: dim only while the filters on screen differ from the ones asked for.
    refreshing: Boolean(shown) && key !== shown.key && !viewError,
    retryView: () => {
      setRefreshError(null)
      setRetryCount((n) => n + 1)
    },
  }
}
