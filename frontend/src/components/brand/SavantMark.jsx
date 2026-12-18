// Savant mark: an indigo tile with an upward "signal" spark. Own identity, not tied to any other product.
export function SavantMark({ className = 'h-8 w-8' }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="sv-g" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop stopColor="#9a82f5" />
          <stop offset="1" stopColor="#6a4fe0" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#sv-g)" />
      <path d="M8 21.5l5-5.5 3.6 3.4L24 11" fill="none" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="24" cy="11" r="2.2" fill="#ffffff" />
    </svg>
  )
}

export function SavantLogo({ dark = false }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <SavantMark className="h-8 w-8 shrink-0" />
      <span className={`font-display text-[17px] font-bold tracking-[-0.03em] ${dark ? 'text-white' : 'text-text'}`}>
        Savant<span className="text-brand"> AI</span>
      </span>
    </span>
  )
}
