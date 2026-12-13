import { buildAgentPrompt, runUrl } from '~/lib/prompt'
import { PARTS, partOf } from '~/lib/suggestions'
import { CopyButton } from './CopyButton'

export interface PromptItem {
  /** the subject's stored tool label (decides which kind of access the part asks for) */
  tool: string | null
  token: string
}

/** The prompt a human pastes into their agent for a set of runs of one product: one part per run. */
export function RunPrompts({ origin, agent, items, compact = false }: { origin: string; agent: string; items: PromptItem[]; compact?: boolean }) {
  const multi = items.length > 1
  const prompt = buildAgentPrompt({ parts: items.map((p, i) => ({ tool: p.tool, url: runUrl(origin, p.token, multi ? i + 1 : undefined) })) })
  return (
    <div className="rounded-xl border border-ink-700 bg-ink-950/50 p-4" data-run-prompt>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-medium text-ink-100">Paste into a fresh chat with {agent}</div>
          <div className="mt-0.5 text-xs text-ink-400">
            {multi ? `${items.length} parts: ` : 'Tests: '}
            {items.map((p) => PARTS[partOf(p.tool)].label).join(' · ')}
          </div>
        </div>
        <CopyButton text={prompt} label="Copy prompt" className="btn-primary py-1.5 shrink-0" />
      </div>
      {!compact && (
        <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-ink-700 bg-ink-950 p-3 font-mono text-xs leading-relaxed text-ink-300">{prompt}</pre>
      )}
    </div>
  )
}
