import { useCallback, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const GAP = 10

// Where the bubble sits for each side, from the trigger's bounding box.
function place(rect, side) {
  switch (side) {
    case 'bottom':
      return { top: rect.bottom + GAP, left: rect.left + rect.width / 2, transform: 'translateX(-50%)' }
    case 'top':
      return { top: rect.top - GAP, left: rect.left + rect.width / 2, transform: 'translate(-50%, -100%)' }
    case 'left':
      return { top: rect.top + rect.height / 2, left: rect.left - GAP, transform: 'translate(-100%, -50%)' }
    default:
      return { top: rect.top + rect.height / 2, left: rect.right + GAP, transform: 'translateY(-50%)' }
  }
}

const ARROW = {
  right: '-left-1 top-1/2 -translate-y-1/2',
  left: '-right-1 top-1/2 -translate-y-1/2',
  bottom: 'left-1/2 -top-1 -translate-x-1/2',
  top: 'left-1/2 -bottom-1 -translate-x-1/2',
}

/**
 * Themed tooltip: a deep-violet bubble that follows the app's look instead of the browser's
 * native `title` box. Rendered in a portal with fixed position, so a scrolling or clipping
 * parent (the sidebar) can't cut it off. Shows on hover and keyboard focus.
 */
export default function Tooltip({ label, side = 'right', disabled = false, className = 'inline-flex', children }) {
  const ref = useRef(null)
  const id = useId()
  const [pos, setPos] = useState(null)

  const show = useCallback(() => {
    if (disabled || !ref.current) return
    setPos(place(ref.current.getBoundingClientRect(), side))
  }, [disabled, side])
  const hide = useCallback(() => setPos(null), [])

  if (disabled || !label) return <span className={className}>{children}</span>

  return (
    <span
      ref={ref}
      className={className}
      aria-describedby={pos ? id : undefined}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onKeyDown={(e) => e.key === 'Escape' && hide()}
    >
      {children}
      {pos &&
        createPortal(
          <span
            id={id}
            role="tooltip"
            style={{ position: 'fixed', top: pos.top, left: pos.left, transform: pos.transform }}
            className="pointer-events-none z-[100] whitespace-nowrap rounded-lg bg-[#1f1a3d] px-3 py-1.5 text-[12px] font-semibold text-white shadow-float animate-[tip-in_120ms_ease-out]"
          >
            {label}
            <span className={`absolute h-2 w-2 rotate-45 bg-[#1f1a3d] ${ARROW[side] || ARROW.right}`} aria-hidden="true" />
          </span>,
          document.body,
        )}
    </span>
  )
}
