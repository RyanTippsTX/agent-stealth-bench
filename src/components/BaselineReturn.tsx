import { useEffect, useState } from 'react'

/** A navigation hint for this tab only. Never use the title or this hint in the assessment. */
export function useLastBaseline() {
  const [current, setCurrent] = useState<{ runId: string; path: string } | null>(null)
  useEffect(() => {
    try {
      const baseline = JSON.parse(sessionStorage.getItem('asb:baseline') ?? 'null')
      if (typeof baseline?.path === 'string' && typeof baseline.runId === 'string' && /^[a-f\d-]{36}$/i.test(baseline.runId)) setCurrent(baseline)
    } catch {}
  }, [])
  return current
}

/** Only the tab that opened this specific personal task gets a route back. The report still requires its owner cookie. */
export function BaselineReturn({ closed = false }: { closed?: boolean }) {
  const baseline = useLastBaseline()
  if (baseline && baseline.path === window.location.pathname)
    return <a href={`/runs/${baseline.runId}`} className="btn-primary mt-3" data-baseline-return>View my results →</a>
  return closed ? null : <p className="mt-1 text-sm text-ink-300">You can close this page and tell the person who sent you that it’s finished.</p>
}
