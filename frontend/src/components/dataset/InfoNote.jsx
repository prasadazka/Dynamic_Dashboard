import { useId, useState } from 'react'
import { FiInfo } from 'react-icons/fi'

// "How is this calculated?" for a card: a button that shows a small note on click, Enter or keyboard focus.
// The note stays in the DOM (visually hidden when closed) so aria-describedby always points at it.
export const InfoButton = ({ open, setOpen, noteId }) => (
  <button
    type="button"
    aria-label="How is this calculated?"
    aria-expanded={open}
    aria-describedby={noteId}
    onClick={() => setOpen((v) => !v)}
    onFocus={(e) => e.currentTarget.matches(':focus-visible') && setOpen(true)}
    onBlur={() => setOpen(false)}
    onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
    className={`p-1.5 rounded-lg transition-colors hover:text-brand hover:bg-brand-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
      open ? 'text-brand bg-brand-soft' : 'text-gray-400'
    }`}
  >
    <FiInfo className="w-4 h-4" aria-hidden="true" />
  </button>
)

export const InfoText = ({ open, noteId, text }) => (
  <p id={noteId} className={open ? 'mt-1 mb-2 rounded-lg bg-brand-soft px-3 py-2 text-[11.5px] leading-snug text-brand-ink' : 'sr-only'}>
    {text || 'No description available.'}
  </p>
)

export function useInfoNote() {
  const [open, setOpen] = useState(false)
  const noteId = useId()
  return { open, setOpen, noteId }
}
