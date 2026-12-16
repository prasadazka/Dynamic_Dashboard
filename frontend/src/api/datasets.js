// Client for the backend datasets API (see backend/api/datasets.py).

export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

async function request(path, options = {}) {
  let response
  try {
    response = await fetch(path, options)
  } catch {
    throw new ApiError('Could not reach the server. Check your connection and try again.', 0)
  }
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = typeof body?.detail === 'string' ? body.detail : null
    throw new ApiError(detail || `Request failed (${response.status}).`, response.status)
  }
  return body
}

const json = (data) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(data),
})

export function uploadDataset(files) {
  const form = new FormData()
  files.forEach((file) => form.append('files', file))
  return request('/api/datasets', { method: 'POST', body: form })
}

export const getDataset = (id) => request(`/api/datasets/${encodeURIComponent(id)}`)

export function getDashboard(id, filters = []) {
  const query = filters.length ? `?filters=${encodeURIComponent(JSON.stringify(filters))}` : ''
  return request(`/api/datasets/${encodeURIComponent(id)}/dashboard${query}`)
}

export const askQuestion = (id, { question, history, filters }) =>
  request(`/api/datasets/${encodeURIComponent(id)}/chat`, json({ question, history, filters }))
