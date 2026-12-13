import { TIER_META, type ToolTier } from '~/lib/tiers'

const COLOR: Record<ToolTier, string> = {
  human: 'border-pass/40 text-pass',
  own_browser: 'border-pass/40 text-pass',
  automated_browser: 'border-warn/40 text-warn',
  cloud_browser: 'border-warn/40 text-warn',
  fetcher: 'border-fail/40 text-fail',
  script: 'border-fail/40 text-fail',
  search: 'border-ink-600 text-ink-400',
}

/** Small label for the kind of web access a tool is. */
export function TierChip({ tier }: { tier: ToolTier | undefined }) {
  if (!tier) return <span className="whitespace-nowrap rounded-full border border-ink-600 px-2 py-0.5 text-[11px] text-ink-400">Custom tool</span>
  return (
    <span data-tier={tier} title={TIER_META[tier].what} className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] ${COLOR[tier]}`}>
      {TIER_META[tier].label}
    </span>
  )
}
