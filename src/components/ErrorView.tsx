import { Link } from '@tanstack/react-router'

export function ErrorView({ error }: { error: unknown }) {
  const msg = error instanceof Error ? error.message : String(error)
  return (
    <div className="min-h-screen grid place-items-center px-4">
      <div className="card p-8 max-w-lg w-full">
        <p className="font-mono text-fail text-sm">error</p>
        <h1 className="font-display text-2xl mt-2">Something went wrong</h1>
        <pre className="mt-4 text-xs text-ink-300 whitespace-pre-wrap break-words font-mono bg-ink-950 rounded-lg p-3 border border-ink-700">{msg}</pre>
        <Link to="/" className="btn-ghost mt-6">Back home</Link>
      </div>
    </div>
  )
}
