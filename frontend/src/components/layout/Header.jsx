import { useSelector, useDispatch } from 'react-redux'
import { useLocation, Link } from 'react-router-dom'
import { FiMenu, FiMessageSquare, FiChevronRight, FiPlus } from 'react-icons/fi'
import { toggleChat } from '../../store/slices/uiSlice'
import { getTheme } from '../../utils/domainTheme'

// Full-width top bar: menu + logo on the left, breadcrumb, page actions on the right.
const Header = ({ toggleSidebar, isSidebarOpen, wide = true }) => {
  const dispatch = useDispatch()
  const { chatOpen, domain, datasetId } = useSelector((state) => state.ui)
  const theme = getTheme(domain)
  const { pathname } = useLocation()

  // Both dataset pages (Dashboard, Analytics) have the chat panel.
  const onDataset = Boolean(datasetId) && [`/d/${datasetId}`, `/d/${datasetId}/analytics`].includes(pathname)
  const page = onDataset ? (pathname.endsWith('/analytics') ? 'Analytics' : 'Dashboard') : 'Upload'
  const section = onDataset ? `${theme.label} dataset` : 'Workspace'

  return (
    <header className="relative z-10 flex items-center h-[var(--header-h)] shrink-0 bg-white border-b border-line-2">
      <div className="flex items-center justify-between w-full gap-4 px-4 md:px-8">
        <div className="flex items-center min-w-0 gap-3">
          {!wide && <button
            type="button"
            className="p-2 -ml-2 rounded-lg text-gray-600 hover:text-text hover:bg-sunken transition-colors"
            onClick={toggleSidebar}
            aria-label={isSidebarOpen ? (wide ? 'Collapse sidebar' : 'Close sidebar') : (wide ? 'Expand sidebar' : 'Open sidebar')}
            aria-expanded={isSidebarOpen}
          >
            <FiMenu className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
          </button>}
          <nav aria-label="Breadcrumb" className="flex items-center min-w-0 gap-1.5 text-[14px]">
            <Link to="/" className="text-mute hover:text-text truncate transition-colors">{section}</Link>
            <FiChevronRight className="w-4 h-4 text-faint shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="font-semibold text-text truncate" aria-current="page">{page}</span>
          </nav>
        </div>

        <div className="flex items-center gap-2">
        {onDataset && (
          <Link
            to="/"
            className="hidden sm:inline-flex items-center gap-2 h-10 px-4 rounded-xl text-[13px] font-semibold text-text bg-white border border-line-2 hover:bg-sunken transition-colors"
          >
            <FiPlus className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            New upload
          </Link>
        )}
        {onDataset && (
          <button
            type="button"
            id="ask-data-button"
            aria-label="Ask Data"
            aria-expanded={chatOpen}
            aria-controls={chatOpen ? 'ask-data-panel' : undefined}
            onClick={() => dispatch(toggleChat())}
            className={`inline-flex items-center gap-2 h-10 px-4 rounded-xl text-[13px] font-semibold transition-all duration-150 ${
              chatOpen
                ? 'bg-brand-soft text-brand-ink ring-1 ring-inset ring-brand/30'
                : 'bg-gold text-gold-ink shadow-card hover:bg-gold-600'
            }`}
          >
            <FiMessageSquare className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            <span className="hidden sm:inline" aria-hidden="true">Ask Data</span>
          </button>
        )}
        </div>
      </div>
    </header>
  )
}

export default Header
