import { useLayoutEffect, useRef, useState } from 'react'
import { animateExpand } from '~/lib/expand'

/**
 * Renders its children only while `open`, with a quick height + fade animation on the way in and out
 * (it stays mounted until the closing animation ends). Put spacing inside it, not as margin on it,
 * or the margin would snap instead of animating.
 */
export function Collapse({ open, children, className }: { open: boolean; children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [mounted, setMounted] = useState(open)
  const prev = useRef(open)
  const revealing = useRef(false)

  useLayoutEffect(() => {
    if (prev.current === open) return
    prev.current = open
    if (open) {
      // still mounted means a close was in progress: reverse it from where it is
      if (mounted && ref.current) animateExpand(ref.current, true)
      else {
        revealing.current = true
        setMounted(true)
      }
    } else if (ref.current) {
      animateExpand(ref.current, false, () => setMounted(false))
    }
  }, [open, mounted])

  useLayoutEffect(() => {
    if (!mounted || !revealing.current || !ref.current) return
    revealing.current = false
    animateExpand(ref.current, true, undefined, 0)
  }, [mounted])

  if (!mounted) return null
  return (
    <div ref={ref} className={className} data-expand>
      {children}
    </div>
  )
}
