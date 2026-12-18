import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FiCheck, FiChevronDown, FiSearch } from 'react-icons/fi'

const MAX_H = 288
const SEARCH_FROM = 9 // options; below this a search box is just noise

/**
 * A themed dropdown in place of the browser's <select>.
 * options: [{ value, label }]; value is compared as a string. onChange gets the option's value.
 * `highlight` tints the field when it holds a real choice (e.g. an active filter).
 */
export default function Select({
  value,
  onChange,
  options,
  placeholder = 'Select',
  'aria-label': ariaLabel,
  id: idProp,
  disabled = false,
  highlight = false,
  className = '',
}) {
  const autoId = useId()
  const id = idProp || autoId
  const listId = `${id}-list`
  const triggerRef = useRef(null)
  const popRef = useRef(null)
  const searchRef = useRef(null)
  const listRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({ top: 0, left: 0, width: 200, up: false })
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)

  const selected = options.find((o) => String(o.value) === String(value))
  const searchable = options.length >= SEARCH_FROM
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? options.filter((o) => String(o.label).toLowerCase().includes(q)) : options
  }, [options, query])

  const close = useCallback((refocus = true) => {
    setOpen(false)
    setQuery('')
    if (refocus) triggerRef.current?.focus()
  }, [])

  const openList = () => {
    if (disabled) return
    const at = options.findIndex((o) => String(o.value) === String(value))
    setActive(Math.max(0, at))
    setOpen(true)
  }

  const choose = (o) => {
    if (!o) return
    onChange(o.value)
    close()
  }

  // Under the field; above it when there is no room below.
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return
    const r = triggerRef.current.getBoundingClientRect()
    const width = Math.max(r.width, 200)
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8))
    const room = window.innerHeight - r.bottom - 12
    const up = room < 200 && r.top > room
    setPos({ left, width, up, top: up ? r.top - 6 : r.bottom + 6, maxH: Math.min(MAX_H, (up ? r.top : room) - 8) })
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    const away = (e) => {
      if (!popRef.current?.contains(e.target) && !triggerRef.current?.contains(e.target)) close(false)
    }
    // The list scrolls inside the popover: only a scroll of the page behind it closes it.
    const dismiss = (e) => {
      if (e.type === 'scroll' && popRef.current?.contains(e.target)) return
      close(false)
    }
    document.addEventListener('mousedown', away)
    window.addEventListener('resize', dismiss)
    window.addEventListener('scroll', dismiss, true)
    return () => {
      document.removeEventListener('mousedown', away)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('scroll', dismiss, true)
    }
  }, [open, close])

  useEffect(() => {
    if (!open) return
    if (searchable) searchRef.current?.focus()
    else listRef.current?.focus()
  }, [open, searchable])

  useEffect(() => {
    if (open) listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [open, active, shown])

  useEffect(() => setActive(0), [query])

  const onTriggerKey = (e) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
      e.preventDefault()
      openList()
    }
  }

  const onListKey = (e) => {
    const last = shown.length - 1
    if (e.key === 'ArrowDown') setActive((a) => Math.min(last, a + 1))
    else if (e.key === 'ArrowUp') setActive((a) => Math.max(0, a - 1))
    else if (e.key === 'Home') setActive(0)
    else if (e.key === 'End') setActive(last)
    else if (e.key === 'Enter' || (e.key === ' ' && !searchable)) choose(shown[active])
    else if (e.key === 'Escape') close()
    else if (e.key === 'Tab') close(false)
    else if (!searchable && e.key.length === 1) {
      // type-ahead: jump to the next label starting with the key
      const k = e.key.toLowerCase()
      const from = shown.findIndex((o, i) => i > active && String(o.label).toLowerCase().startsWith(k))
      const any = from >= 0 ? from : shown.findIndex((o) => String(o.label).toLowerCase().startsWith(k))
      if (any >= 0) setActive(any)
      return
    } else return
    e.preventDefault()
  }

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => (open ? close(false) : openList())}
        onKeyDown={onTriggerKey}
        className={`group flex h-10 w-full items-center justify-between gap-2 rounded-lg border bg-white px-3 text-left text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/30 disabled:cursor-not-allowed disabled:bg-canvas disabled:text-gray-400 ${
          open
            ? 'border-brand ring-2 ring-brand/20'
            : highlight
              ? 'border-brand/50 bg-brand-soft/50 hover:border-brand'
              : 'border-line-2 hover:border-brand disabled:hover:border-line-2'
        } ${className}`}
      >
        <span className={`truncate ${selected ? (highlight ? 'font-medium text-brand-ink' : 'text-text') : 'text-gray-500'}`}>
          {selected ? selected.label : placeholder}
        </span>
        <FiChevronDown className={`h-4 w-4 flex-shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180 text-brand' : ''}`} aria-hidden="true" />
      </button>

      {open &&
        createPortal(
          <div
            ref={popRef}
            style={{
              position: 'fixed',
              left: pos.left,
              width: pos.width,
              ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }),
            }}
            className="z-[80] animate-[tip-in_120ms_ease-out] overflow-hidden rounded-xl border border-line-2 bg-white shadow-float"
            onKeyDown={onListKey}
          >
            {searchable && (
              <div className="flex items-center gap-2 border-b border-line px-3 py-2">
                <FiSearch className="h-4 w-4 flex-shrink-0 text-gray-400" aria-hidden="true" />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search…"
                  aria-label="Search options"
                  aria-controls={listId}
                  aria-activedescendant={shown[active] ? `${id}-opt-${active}` : undefined}
                  className="w-full bg-transparent text-sm text-text placeholder:text-gray-400 focus:outline-none"
                />
              </div>
            )}
            <ul
              ref={listRef}
              id={listId}
              role="listbox"
              tabIndex={-1}
              aria-label={ariaLabel}
              aria-activedescendant={!searchable && shown[active] ? `${id}-opt-${active}` : undefined}
              style={{ maxHeight: pos.maxH || MAX_H }}
              className="overflow-y-auto p-1.5 focus:outline-none"
            >
              {shown.length === 0 && <li className="px-3 py-6 text-center text-[13px] text-gray-500">No matches</li>}
              {shown.map((o, i) => {
                const on = String(o.value) === String(value)
                const cur = i === active
                return (
                  <li
                    key={`${i}-${o.value}`}
                    id={`${id}-opt-${i}`}
                    role="option"
                    aria-selected={on}
                    data-active={cur}
                    onMouseEnter={() => setActive(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(o)}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm ${
                      cur ? 'bg-brand-soft' : ''
                    } ${on ? 'font-semibold text-brand-ink' : 'text-text'}`}
                  >
                    <span className="truncate">{o.label}</span>
                    {on && <FiCheck className="h-4 w-4 flex-shrink-0 text-brand" aria-hidden="true" />}
                  </li>
                )
              })}
            </ul>
          </div>,
          document.body,
        )}
    </>
  )
}
