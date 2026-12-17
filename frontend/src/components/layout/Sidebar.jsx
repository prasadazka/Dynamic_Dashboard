import { useSelector } from 'react-redux'
import { Link, useLocation } from 'react-router-dom'
import { FiBarChart2, FiHome, FiUpload } from 'react-icons/fi'
import { getTheme, gradientCss } from '../../utils/domainTheme'
import { datasetPaths, filterSearch } from '../../utils/datasetPaths'

// wide (md and up): a rail that expands in place. Narrow: an overlay drawer, inert while closed.
const Sidebar = ({ isOpen, wide = true }) => {
  const location = useLocation()
  const { domain, datasetId } = useSelector((state) => state.ui)
  const theme = getTheme(domain)
  const ThemeIcon = theme.Icon
  const hidden = !wide && !isOpen

  // The dataset pages keep the current filters (?f=) when on one of this dataset's pages.
  const paths = datasetId ? datasetPaths(datasetId) : null
  const onDataset = paths && [paths.dashboard, paths.analytics].includes(location.pathname)
  const search = onDataset ? filterSearch(new URLSearchParams(location.search)) : ''
  const navItems = [
    { Icon: FiUpload, label: 'Upload', path: '/' },
    ...(paths
      ? [
          { Icon: FiHome, label: 'Dashboard', path: paths.dashboard, search },
          { Icon: FiBarChart2, label: 'Analytics', path: paths.analytics, search },
        ]
      : []),
  ]

  return (
    <aside
      aria-hidden={hidden || undefined}
      inert={hidden ? '' : undefined}
      className={`bg-white shadow-lg transition-all duration-300 ease-in-out ${
        wide
          ? `relative z-20 flex-shrink-0 ${isOpen ? 'w-64' : 'w-16'}`
          : `fixed inset-y-0 left-0 z-30 w-64 ${isOpen ? 'translate-x-0' : '-translate-x-full invisible'}`
      }`}
    >
      <div className="flex flex-col h-full">
        <div className="flex items-center gap-3 h-16 px-4 border-b border-gray-100">
          <div
            className="flex-shrink-0 h-9 w-9 rounded-xl shadow-md flex items-center justify-center text-white"
            style={{ background: gradientCss(theme) }}
          >
            <ThemeIcon className="w-5 h-5" />
          </div>
          {isOpen && (
            <div className="min-w-0">
              <h1 className={`text-sm font-bold text-gray-900 leading-tight truncate ${theme.fontTracking}`}>
                Savant AI
              </h1>
              <p className="text-[11px] text-gray-500 truncate">
                {domain ? `${domain} Intelligence` : 'Adaptive Analytics'}
              </p>
            </div>
          )}
        </div>

        <nav className="flex-1 px-2 py-4 space-y-1">
          {navItems.map(({ Icon, label, path, search: query = '' }) => {
            const active = location.pathname === path
            return (
              <Link
                key={label}
                to={{ pathname: path, search: query }}
                aria-current={active ? 'page' : undefined}
                className={`relative flex items-center px-4 py-3 text-sm font-medium rounded-xl transition-all ${
                  active ? 'text-white shadow-md' : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                }`}
                style={active ? { background: gradientCss(theme) } : undefined}
              >
                <Icon className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                <span className={`ml-3 ${isOpen ? 'block' : 'hidden md:block md:ml-0 md:sr-only'}`}>{label}</span>
              </Link>
            )
          })}
        </nav>

        <div className="p-4 border-t border-gray-100">
          <div className={`text-xs text-gray-400 ${isOpen ? 'block' : 'hidden md:block'}`}>
            <p>v2.0.0</p>
          </div>
        </div>
      </div>
    </aside>
  )
}

export default Sidebar
