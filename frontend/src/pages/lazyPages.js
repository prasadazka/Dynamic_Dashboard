// The dataset pages, loaded on demand so the Upload page ships without the charts and the chat.
import { lazy } from 'react'

const RELOADED = 'savant-chunk-reload'

// After a deploy the old hashed chunks are gone: a tab opened before it fails to load a page.
// Reload once to pick up the new index.html (the flag stops a reload loop if the server is down).
function load(importer) {
  return () =>
    importer().then(
      (module) => {
        sessionStorage.removeItem(RELOADED)
        return module
      },
      (error) => {
        if (!sessionStorage.getItem(RELOADED)) {
          sessionStorage.setItem(RELOADED, '1')
          window.location.reload()
          return new Promise(() => {}) // keep the fallback up until the page reloads
        }
        throw error
      },
    )
}

const loadDatasetPage = load(() => import('./DatasetPage'))
const loadAnalyticsPage = load(() => import('./AnalyticsPage'))

export const DatasetPage = lazy(loadDatasetPage)
export const AnalyticsPage = lazy(loadAnalyticsPage)

// Fetch the dashboard's code while an upload is processed, so the page opens at once afterwards.
export function preloadDatasetPage() {
  loadDatasetPage().catch(() => {}) // a failure shows when the page is opened
}
