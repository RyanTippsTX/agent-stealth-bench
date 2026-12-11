export function Logo({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="8" fill="#10151d" />
      <circle cx="16" cy="16" r="9" fill="none" stroke="#5eead4" strokeWidth="2.5" />
      <circle cx="16" cy="16" r="3.2" fill="#5eead4" />
      <path d="M16 3v5M16 24v5M3 16h5M24 16h5" stroke="#5eead4" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}
