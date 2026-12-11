import { buildAgentPrompt, runUrl } from '~/lib/prompt'
import { CopyButton } from './CopyButton'

export function RunPrompt({ origin, token, tool, compact = false }: { origin: string; token: string; tool: string | null; compact?: boolean }) {
  const url = runUrl(origin, token)
  const prompt = buildAgentPrompt({ url, tool })
  return (
    <div className="space-y-3">
      <div>
        <div className="label">Run URL</div>
        <div className="flex items-center gap-2">
          <code className="flex-1 truncate rounded-lg border border-ink-700 bg-ink-950 px-3 py-2 font-mono text-xs text-ink-200">{url}</code>
          <CopyButton text={url} label="Copy URL" />
        </div>
      </div>
      <div>
        <div className="flex items-center justify-between">
          <div className="label">Prompt for your agent</div>
          <CopyButton text={prompt} label="Copy prompt" className="btn-primary py-1.5" />
        </div>
        {!compact && (
          <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border border-ink-700 bg-ink-950 p-3 font-mono text-xs leading-relaxed text-ink-300">{prompt}</pre>
        )}
      </div>
    </div>
  )
}
