import { TIER_META, type ToolTier } from '~/lib/tiers'

/** A client observation has no score or severity of its own. */
export function TierChip({ tier }: { tier: ToolTier | undefined }) {
  const meta = tier && TIER_META[tier]
  return (
    <span data-tier={tier} title={meta?.what} className="rounded-full border border-ink-600 px-2 py-0.5 text-[11px] text-ink-200">
      {meta?.label ?? 'Not visited yet'}
    </span>
  )
}
