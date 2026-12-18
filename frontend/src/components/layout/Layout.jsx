import { useEffect, useState } from 'react'
import { useSelector, useDispatch } from 'react-redux'
import { useLocation } from 'react-router-dom'
import { setSidebarOpen, toggleSidebar } from '../../store/slices/uiSlice'
import Sidebar from './Sidebar'
import Header from './Header'

const WIDE = '(min-width: 768px)' // Tailwind's md breakpoint

function useWideScreen() {
  const [wide, setWide] = useState(() => window.matchMedia?.(WIDE).matches ?? true)
  useEffect(() => {
    const query = window.matchMedia?.(WIDE)
    if (!query) return undefined
    const onChange = (e) => setWide(e.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])
  return wide
}

const Layout = ({ children }) => {
  const { sidebarOpen } = useSelector((state) => state.ui)
  const dispatch = useDispatch()
  const wide = useWideScreen()
  const { pathname } = useLocation()

  // A file dropped outside the upload zone would make the browser open it and leave the app.
  useEffect(() => {
    const block = (e) => {
      if (e.dataTransfer?.types?.includes('Files')) e.preventDefault()
    }
    window.addEventListener('dragover', block)
    window.addEventListener('drop', block)
    return () => {
      window.removeEventListener('dragover', block)
      window.removeEventListener('drop', block)
    }
  }, [])

  // On small screens the sidebar is an overlay: close it after navigating.
  useEffect(() => {
    if (!wide) dispatch(setSidebarOpen(false))
  }, [pathname, wide, dispatch])

  return (
    <div className="flex h-screen overflow-hidden bg-canvas">
      <Sidebar isOpen={sidebarOpen} wide={wide} />
      {!wide && sidebarOpen && (
        <div className="fixed inset-0 z-20 bg-gray-900/30" aria-hidden="true" onClick={() => dispatch(setSidebarOpen(false))} />
      )}
      <div className="flex flex-col flex-1 w-0 overflow-hidden">
        <Header toggleSidebar={() => dispatch(toggleSidebar())} isSidebarOpen={sidebarOpen} wide={wide} />
        <main className="relative flex-1 min-h-0 overflow-y-auto focus:outline-none">
          <div className="mx-auto w-full max-w-[1440px] px-4 py-6 md:px-8 md:py-8">{children}</div>
        </main>
      </div>
    </div>
  )
}

export default Layout
