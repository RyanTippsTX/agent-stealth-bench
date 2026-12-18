import { ExplainerSection } from './ExplainerSection'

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
    <dl className="grid gap-x-3 gap-y-1 font-mono text-[11px] leading-snug sm:grid-cols-[auto_minmax(0,1fr)]">
      {entries.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-500">{k}</dt>
          <dd className="mb-1 text-ink-400 [overflow-wrap:anywhere] sm:mb-0">{fmt(v)}</dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * A signal's raw evidence under a quiet label like "Observed in this run": a muted, code-block style panel,
 * so it reads as supporting data rather than competing with the "What this is" callout.
 * Only when there is some: the verdict's one-line summary is already shown on the row, so repeating it
 * here would add nothing.
 */
export function EvidenceBox({ label, evidence }: { label: string; evidence?: Record<string, unknown> | null }) {
  if (!evidence || !Object.keys(evidence).length) return null
  return (
    <ExplainerSection label={label} data-evidence-box="">
      <div className="max-h-48 overflow-auto rounded-md border border-ink-800 bg-ink-950 px-2.5 py-2">
        <Evidence evidence={evidence} />
      </div>
    </ExplainerSection>
  )
}
