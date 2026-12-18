function fmt(v: unknown): string {
  if (v === null || v === undefined) return '—'
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  if (Array.isArray(v) && v.every((x) => typeof x !== 'object' || x === null)) return v.length ? v.join(', ') : '(none)'
  const s = JSON.stringify(v)
  return s.length > 400 ? `${s.slice(0, 400)}…` : s
}

/** A signal's evidence as a short key / value list (long values are cut off; the run page has raw events in full). */
export function Evidence({ evidence }: { evidence: Record<string, unknown> }) {
  const entries = Object.entries(evidence)
  if (!entries.length) return null
  return (
    <dl className="mt-2 grid gap-x-3 gap-y-1 font-mono text-[11px] sm:grid-cols-[auto_minmax(0,1fr)]">
      {entries.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-500">{k}</dt>
          <dd className="mb-1 text-ink-300 [overflow-wrap:anywhere] sm:mb-0">{fmt(v)}</dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * The cyan "this is real data" box: a signal's raw evidence under a label like "Observed in this run".
 * Only when there is some: the verdict's one-line summary is already shown on the row, so repeating it
 * here would add nothing.
 */
export function EvidenceBox({ label, evidence }: { label: string; evidence?: Record<string, unknown> | null }) {
  if (!evidence || !Object.keys(evidence).length) return null
  return (
    <div className="rounded-lg border border-ink-800 bg-ink-950/70 p-3" data-evidence-box>
      <div className="text-xs font-semibold uppercase tracking-wider text-signal">{label}</div>
      <Evidence evidence={evidence} />
    </div>
  )
}
