// Client for the backend datasets API (see backend/api/datasets.py).

export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

const isAbort = (err) => err?.name === 'AbortError'

// FastAPI's validation errors (422) carry `detail` as a list of {loc, msg}.
function detailMessage(detail) {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail) && detail.length) {
    const parts = detail.slice(0, 3).map((d) => {
      const field = Array.isArray(d?.loc) ? d.loc.filter((p) => p !== 'body' && p !== 'query').join(' › ') : ''
      const msg = typeof d?.msg === 'string' ? d.msg : 'is invalid'
      return field ? `${field}: ${msg}` : msg
    })
    return `The request was rejected (${parts.join('; ')}).`
  }
  return null
}

async function request(path, options = {}) {
  let response
  let text
  try {
    response = await fetch(path, options)
    text = await response.text()
  } catch (err) {
    if (isAbort(err)) throw err
    throw new ApiError('Could not reach the server. Check your connection and try again.', 0)
  }
  let body = null
  let parsed = true
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    parsed = false
  }
  if (!response.ok) {
    throw new ApiError(detailMessage(body?.detail) || `Request failed (${response.status}).`, response.status)
  }
  if (!parsed || body === null) {
    throw new ApiError('The server sent an unexpected response. Please try again.', response.status)
  }
  return body
}

const json = (data, signal) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(data),
  signal,
})

export function uploadDataset(files, { signal } = {}) {
  const form = new FormData()
  files.forEach((file) => form.append('files', file))
  return request('/api/datasets', { method: 'POST', body: form, signal })
}

export const getDataset = (id, { signal } = {}) => request(`/api/datasets/${encodeURIComponent(id)}`, { signal })

export function getDashboard(id, filters = [], { signal } = {}) {
  const query = filters.length ? `?filters=${encodeURIComponent(JSON.stringify(filters))}` : ''
  return request(`/api/datasets/${encodeURIComponent(id)}/dashboard${query}`, { signal })
}

export const askQuestion = (id, { question, history, filters }, { signal } = {}) =>
  request(`/api/datasets/${encodeURIComponent(id)}/chat`, json({ question, history, filters }, signal))

const filterQuery = (filters) => (filters?.length ? `filters=${encodeURIComponent(JSON.stringify(filters))}` : '')

// Insights, trends, drivers, breakdowns... for the current filters (see the Analytics tab design).
export function getAnalytics(id, filters = [], { signal } = {}) {
  const query = filterQuery(filters)
  return request(`/api/datasets/${encodeURIComponent(id)}/analytics${query ? `?${query}` : ''}`, { signal })
}

// The first `limit` rows (1..100) of one table: {columns, rows}.
export function getPreview(id, table, limit = 50, { signal } = {}) {
  const params = new URLSearchParams({ table, limit: String(Math.max(1, Math.min(100, limit))) })
  return request(`/api/datasets/${encodeURIComponent(id)}/preview?${params}`, { signal })
}

// One structured query (backend QueryRequest): {columns, rows, more_rows, description}.
export const runQuery = (id, query, filters = [], { signal } = {}) =>
  request(`/api/datasets/${encodeURIComponent(id)}/query`, json({ query, filters }, signal))
