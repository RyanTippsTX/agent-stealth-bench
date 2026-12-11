import { Link } from '@tanstack/react-router'

export function NotFound() {
  return (
    <div className="min-h-screen grid place-items-center px-4">
      <div className="text-center">
        <p className="font-mono text-signal text-sm">404</p>
        <h1 className="font-display text-3xl mt-2">Nothing here</h1>
        <p className="text-ink-300 mt-2">This page or run link doesn't exist.</p>
        <Link to="/" className="btn-ghost mt-6">Back home</Link>
      </div>
    </div>
  )
}
