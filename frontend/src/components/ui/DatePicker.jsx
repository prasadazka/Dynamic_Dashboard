import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FiCalendar, FiChevronLeft, FiChevronRight } from 'react-icons/fi'

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const POPOVER_W = 296
const POPOVER_H = 372

const pad = (n) => String(n).padStart(2, '0')
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const parse = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || '')
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null
}
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const sameDay = (a, b) => a && b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
const show = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const long = (d) => d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

/**
 * A themed calendar in place of the browser's date input.
 * value / min / max are "YYYY-MM-DD" strings (min and max may carry a time); onChange gets the same shape, or '' when cleared.
 */
export default function DatePicker({ value, onChange, min, max, 'aria-label': ariaLabel, placeholder = 'Select date' }) {
  const id = useId()
  const triggerRef = useRef(null)
  const popRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({ top: 0, left: 0 })
  const [mode, setMode] = useState('days') // 'days' | 'months'
  const selected = parse(value)
  const lo = parse(min)
  const hi = parse(max)
  const today = new Date()
  const [cursor, setCursor] = useState(() => selected || hi || today) // the day with keyboard focus; its month is on screen

  const outOfRange = useCallback((d) => Boolean((lo && d < lo) || (hi && d > hi)), [lo, hi])
  const clamp = useCallback((d) => (lo && d < lo ? lo : hi && d > hi ? hi : d), [lo, hi])

  const openPicker = () => {
    const start = selected || clamp(today)
    setCursor(start)
    setMode('days')
    setOpen(true)
  }
  const close = useCallback((refocus = true) => {
    setOpen(false)
    if (refocus) triggerRef.current?.focus()
  }, [])

  // Place under the field, flipping above or shifting left when the window edge is close.
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return
    const r = triggerRef.current.getBoundingClientRect()
    const left = Math.max(8, Math.min(r.left, window.innerWidth - POPOVER_W - 8))
    const below = r.bottom + 8
    const top = below + POPOVER_H > window.innerHeight && r.top - POPOVER_H - 8 > 0 ? r.top - POPOVER_H - 8 : below
    setPos({ top, left })
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    const away = (e) => {
      if (!popRef.current?.contains(e.target) && !triggerRef.current?.contains(e.target)) close(false)
    }
    const dismiss = () => close(false)
    document.addEventListener('mousedown', away)
    window.addEventListener('resize', dismiss)
    window.addEventListener('scroll', dismiss, true)
    return () => {
      document.removeEventListener('mousedown', away)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('scroll', dismiss, true)
    }
  }, [open, close])

  // Keep keyboard focus on the cursor day.
  useEffect(() => {
    if (open && mode === 'days') popRef.current?.querySelector('[data-cursor="true"]')?.focus()
  }, [open, mode, cursor])

  const pick = (d) => {
    if (outOfRange(d)) return
    onChange(iso(d))
    close()
  }

  const year = cursor.getFullYear()
  const month = cursor.getMonth()
  const first = new Date(year, month, 1)
  const lead = (first.getDay() + 6) % 7 // Monday first
  const days = Array.from({ length: 42 }, (_, i) => addDays(first, i - lead))
  const move = (d) => setCursor(clamp(d))
  const shiftMonth = (n) => move(new Date(year, month + n, Math.min(cursor.getDate(), new Date(year, month + n + 1, 0).getDate())))

  const onGridKey = (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]
    if (step) {
      e.preventDefault()
      move(addDays(cursor, step))
    } else if (e.key === 'PageUp' || e.key === 'PageDown') {
      e.preventDefault()
      shiftMonth(e.key === 'PageUp' ? -1 : 1)
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      move(addDays(cursor, e.key === 'Home' ? -((cursor.getDay() + 6) % 7) : 6 - ((cursor.getDay() + 6) % 7)))
    }
  }

  const canPrev = !lo || new Date(year, month, 0) >= lo
  const canNext = !hi || new Date(year, month + 1, 1) <= hi
  const navBtn = 'flex h-8 w-8 items-center justify-center rounded-lg text-gray-600 transition-colors hover:bg-brand-soft hover:text-brand disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-gray-600'

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => (open ? close(false) : openPicker())}
        className={`inline-flex h-9 min-w-[9.5rem] items-center justify-between gap-2 rounded-lg border bg-white px-2.5 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-brand/20 ${
          open ? 'border-brand ring-2 ring-brand/20' : 'border-line-2 hover:border-brand'
        } ${selected ? 'text-text' : 'text-gray-400'}`}
      >
        <span className="tabular-nums">{selected ? show(selected) : placeholder}</span>
        <FiCalendar className={`h-4 w-4 flex-shrink-0 ${open || selected ? 'text-brand' : 'text-gray-400'}`} strokeWidth={1.75} aria-hidden="true" />
      </button>

      {open &&
        createPortal(
          <div
            ref={popRef}
            id={id}
            role="dialog"
            aria-label={ariaLabel ? `${ariaLabel}: choose a date` : 'Choose a date'}
            onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), close())}
            style={{ position: 'fixed', top: pos.top, left: pos.left, width: POPOVER_W }}
            className="z-[100] animate-[tip-in_120ms_ease-out] rounded-2xl border border-line-2 bg-white p-4 shadow-float"
          >
            {/* header */}
            <div className="mb-3 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setMode(mode === 'days' ? 'months' : 'days')}
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[14px] font-bold tracking-tight text-text hover:bg-brand-soft hover:text-brand-ink"
                aria-live="polite"
              >
                {mode === 'days' ? `${MONTHS[month]} ${year}` : year}
              </button>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  className={navBtn}
                  aria-label={mode === 'days' ? 'Previous month' : 'Previous year'}
                  disabled={mode === 'days' ? !canPrev : Boolean(lo && year - 1 < lo.getFullYear())}
                  onClick={() => (mode === 'days' ? shiftMonth(-1) : move(new Date(year - 1, month, 1)))}
                >
                  <FiChevronLeft className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={navBtn}
                  aria-label={mode === 'days' ? 'Next month' : 'Next year'}
                  disabled={mode === 'days' ? !canNext : Boolean(hi && year + 1 > hi.getFullYear())}
                  onClick={() => (mode === 'days' ? shiftMonth(1) : move(new Date(year + 1, month, 1)))}
                >
                  <FiChevronRight className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            </div>

            {mode === 'months' ? (
              <div className="grid grid-cols-3 gap-1.5 py-1">
                {MONTHS.map((name, i) => {
                  const start = new Date(year, i, 1)
                  const end = new Date(year, i + 1, 0)
                  const off = Boolean((lo && end < lo) || (hi && start > hi))
                  const current = i === month
                  return (
                    <button
                      key={name}
                      type="button"
                      disabled={off}
                      onClick={() => {
                        move(new Date(year, i, Math.min(cursor.getDate(), end.getDate())))
                        setMode('days')
                      }}
                      className={`h-11 rounded-xl text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:text-gray-300 ${
                        current ? 'bg-brand text-white' : 'text-gray-700 hover:bg-brand-soft hover:text-brand-ink'
                      }`}
                    >
                      {name.slice(0, 3)}
                    </button>
                  )
                })}
              </div>
            ) : (
              <>
                <div className="mb-1 grid grid-cols-7 text-center" aria-hidden="true">
                  {WEEKDAYS.map((w) => (
                    <span key={w} className="py-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                      {w}
                    </span>
                  ))}
                </div>
                <div role="grid" aria-label={`${MONTHS[month]} ${year}`} className="grid grid-cols-7 gap-y-0.5" onKeyDown={onGridKey}>
                  {days.map((d) => {
                    const inMonth = d.getMonth() === month
                    const off = outOfRange(d)
                    const isSel = sameDay(d, selected)
                    const isToday = sameDay(d, today)
                    const isCursor = sameDay(d, cursor)
                    return (
                      <button
                        key={iso(d)}
                        type="button"
                        role="gridcell"
                        data-cursor={isCursor}
                        tabIndex={isCursor ? 0 : -1}
                        disabled={off}
                        aria-selected={isSel}
                        aria-current={isToday ? 'date' : undefined}
                        aria-label={long(d)}
                        onClick={() => pick(d)}
                        className={`mx-auto flex h-9 w-9 items-center justify-center rounded-full text-[13px] tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 ${
                          isSel
                            ? 'bg-brand font-bold text-white shadow-card'
                            : off
                              ? 'cursor-not-allowed text-gray-300'
                              : isToday
                                ? 'font-bold text-brand ring-1 ring-inset ring-brand/40 hover:bg-brand-soft'
                                : inMonth
                                  ? 'font-medium text-text hover:bg-brand-soft hover:text-brand-ink'
                                  : 'text-gray-400 hover:bg-sunken'
                        }`}
                      >
                        {d.getDate()}
                      </button>
                    )
                  })}
                </div>
              </>
            )}

            {/* footer */}
            <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
              <button
                type="button"
                disabled={!selected}
                onClick={() => {
                  onChange('')
                  close()
                }}
                className="rounded-lg px-2.5 py-1.5 text-[13px] font-semibold text-brand hover:bg-brand-soft disabled:cursor-not-allowed disabled:text-gray-300 disabled:hover:bg-transparent"
              >
                Clear
              </button>
              <button
                type="button"
                disabled={outOfRange(today)}
                onClick={() => pick(today)}
                className="rounded-lg px-2.5 py-1.5 text-[13px] font-semibold text-brand hover:bg-brand-soft disabled:cursor-not-allowed disabled:text-gray-300 disabled:hover:bg-transparent"
              >
                Today
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
