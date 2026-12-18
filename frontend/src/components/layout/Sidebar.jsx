import { useDispatch, useSelector } from 'react-redux'
import { Link, useLocation } from 'react-router-dom'
import { FiBarChart2, FiGrid, FiUploadCloud, FiChevronsLeft, FiChevronsRight, FiX } from 'react-icons/fi'
import { SavantLogo, SavantMark } from '../brand/SavantMark'
import Tooltip from '../ui/Tooltip'
import { getTheme } from '../../utils/domainTheme'
import { datasetPaths, filterSearch } from '../../utils/datasetPaths'
import { setSidebarOpen, toggleSidebar } from '../../store/slices/uiSlice'

const ICON = { strokeWidth: 1.75, 'aria-hidden': true }

function NavItem({ item, active, rail }) {
  const { Icon, label, path, search = '' } = item
  return (
    <Tooltip label={label} side="right" disabled={!rail} className="block">
    <Link
      to={{ pathname: path, search }}
      aria-label={rail ? label : undefined}
      aria-current={active ? 'page' : undefined}
      className={`relative flex items-center gap-3 h-11 rounded-xl text-[14px] font-medium transition-colors duration-150 ease-brand ${
        rail ? 'justify-center' : 'px-3.5'
      } ${active ? 'bg-brand-soft text-brand-ink' : 'text-gray-600 hover:bg-sunken hover:text-text'}`}
    >
      {active && !rail && <span className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-brand" aria-hidden="true" />}
      <Icon className={`w-[19px] h-[19px] shrink-0 ${active ? 'text-brand' : ''}`} {...ICON} />
      {!rail && <span className="truncate">{label}</span>}
    </Link>
    </Tooltip>
  )
}

function NavSection({ title, items, rail, pathname }) {
  return (
    <div className="mb-6">
      {rail ? (
        <div className="mx-4 mb-3 border-t border-line" aria-hidden="true" />
      ) : (
        <p className="px-3.5 mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-500">{title}</p>
      )}
      <div className="space-y-1">
        {items.map((item) => (
          <NavItem key={item.label} item={item} rail={rail} active={pathname === item.path} />
        ))}
      </div>
    </div>
  )
}

// wide (md and up): a rail that expands in place. Narrow: an overlay drawer, inert while closed.
const Sidebar = ({ isOpen, wide = true }) => {
  const dispatch = useDispatch()
  const { pathname, search: currentSearch } = useLocation()
  const { domain, datasetId } = useSelector((state) => state.ui)
  const theme = getTheme(domain)
  const DomainIcon = theme.Icon
  const hidden = !wide && !isOpen
  const rail = wide && !isOpen

  const paths = datasetId ? datasetPaths(datasetId) : null
  const onDataset = paths && [paths.dashboard, paths.analytics].includes(pathname)
  const search = onDataset ? filterSearch(new URLSearchParams(currentSearch)) : ''

  const workspace = [{ Icon: FiUploadCloud, label: 'Upload', path: '/' }]
  const dataset = paths
    ? [
        { Icon: FiGrid, label: 'Dashboard', path: paths.dashboard, search },
        { Icon: FiBarChart2, label: 'Analytics', path: paths.analytics, search },
      ]
    : []

  return (
    <aside
      aria-label="Primary"
      aria-hidden={hidden || undefined}
      inert={hidden ? '' : undefined}
      className={`text-text transition-[width,transform] duration-300 ease-brand ${
        wide
          ? `relative z-20 shrink-0 bg-white border-r border-line-2 ${isOpen ? 'w-[var(--sidebar-w)]' : 'w-[var(--sidebar-w-rail)]'}`
          : `fixed inset-y-0 left-0 z-30 w-[var(--sidebar-w)] bg-white border-r border-line-2 shadow-float ${isOpen ? 'translate-x-0' : '-translate-x-full invisible'}`
      }`}
    >
      <div className="flex flex-col h-full">
        <div className={`flex items-center h-[var(--header-h)] shrink-0 border-b border-line-2 ${rail ? 'justify-center' : 'justify-between pl-5 pr-3'}`}>
          {rail ? (
            <Tooltip label="Expand sidebar" side="right">
            <button
              type="button"
              onClick={() => dispatch(toggleSidebar())}
              aria-label="Expand sidebar"
              className="group relative flex h-10 w-10 items-center justify-center rounded-xl hover:bg-sunken transition-colors"
            >
              <SavantMark className="h-9 w-9 transition-opacity group-hover:opacity-0 group-focus-visible:opacity-0" />
              <FiChevronsRight className="absolute w-5 h-5 text-gray-600 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" {...ICON} />
            </button>
            </Tooltip>
          ) : (
            <>
              <Link to="/" aria-label="Savant AI, go to upload">
                <SavantLogo />
              </Link>
              <Tooltip label={wide ? 'Collapse sidebar' : 'Close sidebar'} side="right">
              <button
                type="button"
                onClick={() => (wide ? dispatch(toggleSidebar()) : dispatch(setSidebarOpen(false)))}
                aria-label={wide ? 'Collapse sidebar' : 'Close sidebar'}
                className="p-2 rounded-lg text-gray-500 hover:text-text hover:bg-sunken transition-colors"
              >
                {wide ? <FiChevronsLeft className="w-[18px] h-[18px]" {...ICON} /> : <FiX className="w-5 h-5" {...ICON} />}
              </button>
              </Tooltip>
            </>
          )}
        </div>

        <nav aria-label="Sections" className="flex-1 overflow-y-auto pt-3 px-3">
          <NavSection title="Workspace" items={workspace} rail={rail} pathname={pathname} />
          {dataset.length > 0 && <NavSection title={`${theme.label} dataset`} items={dataset} rail={rail} pathname={pathname} />}
        </nav>

        {paths && (
          <div className="p-3">
            <Tooltip label={`${theme.label} dataset`} side="right" disabled={!rail} className="block">
            <div
              className={`flex items-center gap-3 rounded-xl bg-canvas border border-line ${rail ? 'justify-center h-11' : 'p-3'}`}
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand">
                <DomainIcon className="w-[18px] h-[18px]" {...ICON} />
              </span>
              {!rail && (
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-text truncate">{theme.label}</p>
                  <p className="text-[11px] text-mute truncate">{theme.tagline}</p>
                </div>
              )}
            </div>
            </Tooltip>
          </div>
        )}

      </div>
    </aside>
  )
}

export default Sidebar
