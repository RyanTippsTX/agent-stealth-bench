import { buildAgentPrompt, runUrl } from '~/lib/prompt'
import { groupBySession } from '~/lib/suggestions'
import { CopyButton } from './CopyButton'

export interface PromptItem {
  tool: string | null
  token: string
}

/**
 * The prompt(s) a human pastes into their agent for a set of runs of one product. Tools the agent can
 * reach from one conversation share a multi-part prompt; a tool in another mode or app gets its own.
 */
export function RunPrompts({ origin, agent, items, compact = false }: { origin: string; agent: string; items: PromptItem[]; compact?: boolean }) {
  const groups = groupBySession(agent, items)
  return (
    <div className="space-y-5" data-run-prompts>
      {groups.length > 1 && (
        <p className="text-sm text-ink-300">
          {agent} reaches the web from {groups.length} different places, and it can't switch between them inside one conversation. So there are{' '}
          {groups.length} prompts: paste each one where it says.
        </p>
      )}
      {groups.map((g, gi) => {
        const multi = g.parts.length > 1
        const parts = g.parts.map((p, i) => ({ tool: p.tool, url: runUrl(origin, p.token, multi ? i + 1 : undefined) }))
        const prompt = buildAgentPrompt({ parts })
        return (
          <div key={g.key} className="rounded-xl border border-ink-700 bg-ink-950/50 p-4" data-prompt-group={g.key}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-medium text-ink-100">
                  {groups.length > 1 && <span className="text-signal">Prompt {gi + 1} of {groups.length} · </span>}
                  Paste into: {g.where}
                </div>
                <div className="mt-0.5 text-xs text-ink-400">
                  {multi ? `${g.parts.length} parts, one per tool: ` : 'Tests: '}
                  {g.parts.map((p) => p.tool || 'web tool').join(' · ')}
                </div>
                {g.setup && <div className="mt-1 text-xs text-warn">First: {g.setup}</div>}
              </div>
              <CopyButton text={prompt} label="Copy prompt" className="btn-primary py-1.5 shrink-0" />
            </div>
            {!compact && (
              <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-ink-700 bg-ink-950 p-3 font-mono text-xs leading-relaxed text-ink-300">{prompt}</pre>
            )}
          </div>
        )
      })}
    </div>
  )
}
