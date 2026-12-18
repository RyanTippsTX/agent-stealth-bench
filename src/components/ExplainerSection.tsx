/**
 * One labeled part of the explanation below the "What this is" callout. Every part uses the same quiet
 * label and body, so they read as one organized set rather than a mix of colors.
 */
export function ExplainerSection({ label, children, ...rest }: { label: string; children: React.ReactNode } & Record<`data-${string}`, string>) {
  return (
    <section className="mt-4" {...rest}>
      <div className="mb-1 text-[11px] font-medium uppercase tracking-wider text-ink-500">{label}</div>
      {children}
    </section>
  )
}
