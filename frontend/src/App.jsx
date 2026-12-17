import { Routes, Route, Link, useParams } from 'react-router-dom'
import Upload from './pages/Upload'
import DatasetPage from './pages/DatasetPage'
import AnalyticsPage from './pages/AnalyticsPage'
import Layout from './components/layout/Layout'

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
      <Routes>
        <Route path="/" element={<Upload />} />
        <Route path="/d/:id" element={<DatasetRoute />} />
        <Route path="/d/:id/analytics" element={<AnalyticsRoute />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Layout>
  )
}

export default App
