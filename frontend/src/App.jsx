import { Suspense } from 'react'
import { Routes, Route, Link, useParams } from 'react-router-dom'
import Upload from './pages/Upload'
import Layout from './components/layout/Layout'
import { AnalyticsPage, DatasetPage } from './pages/lazyPages'

// Shown while a page's code loads (usually a moment; the page then shows its own skeleton).
const PageLoading = () => (
  <div className="space-y-4 animate-pulse" role="status">
    <span className="sr-only">Loading…</span>
    <div className="h-28 bg-gray-200 rounded-2xl" />
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-24 bg-gray-200 rounded-2xl" />
      ))}
    </div>
  </div>
)

const NotFound = () => (
  <div className="max-w-md mx-auto text-center py-20">
    <h1 className="text-2xl font-bold text-gray-900 mb-2">Page not found</h1>
    <Link to="/" className="text-primary-600 hover:underline">Upload a dataset</Link>
  </div>
)

// A fresh page (state, filters, chat) per dataset id.
const DatasetRoute = () => {
  const { id } = useParams()
  return <DatasetPage key={id} />
}

const AnalyticsRoute = () => {
  const { id } = useParams()
  return <AnalyticsPage key={id} />
}

function App() {
  return (
    <Layout>
      <Suspense fallback={<PageLoading />}>
        <Routes>
          <Route path="/" element={<Upload />} />
          <Route path="/d/:id" element={<DatasetRoute />} />
          <Route path="/d/:id/analytics" element={<AnalyticsRoute />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </Layout>
  )
}

export default App
