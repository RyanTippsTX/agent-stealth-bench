export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return '—'
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60) return `${s}s ago`
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 48) return `${h}h ago`
  return `${Math.round(h / 24)}d ago`
}

/** Relative time for the last day ("3h ago"), the date and time after that. */
export function runTime(iso: string): string {
  return Date.now() - new Date(iso).getTime() < 24 * 60 * 60 * 1000 ? timeAgo(iso) : fullDate(iso)
}

/** Local date and time, e.g. "Dec 16, 2:46 AM" (with the year when it isn't this year). */
export function fullDate(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit',
  })
}

/**
 * The date a run is shown with: when it was completed, else when it started, else when it was created,
 * with a word saying which.
 */
export function runDate(run: { created_at: string; started_at: string | null; completed_at: string | null }): { iso: string; what: 'Completed' | 'Started' | 'Created' } {
  if (run.completed_at) return { iso: run.completed_at, what: 'Completed' }
  if (run.started_at) return { iso: run.started_at, what: 'Started' }
  return { iso: run.created_at, what: 'Created' }
}
