// URL helpers for the dataset pages. Kept apart from DatasetShell so the sidebar (on every page,
// the Upload page included) does not pull in the chat and its Markdown renderer.

// `?f=...` of the current URL (the filters), to carry across the dataset pages; '' without filters.
export function filterSearch(searchParams) {
  const f = searchParams.get('f')
  return f ? `?${new URLSearchParams({ f })}` : ''
}

export const datasetPaths = (id) => ({
  dashboard: `/d/${id}`,
  analytics: `/d/${id}/analytics`,
})
