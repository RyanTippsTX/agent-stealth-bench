import { useServerFn } from '@tanstack/react-start'
import { useState } from 'react'
import { deleteRun } from '~/server/data.functions'

/** Asks for confirmation, deletes the run and its events, then calls onDeleted. */
export function DeleteRunButton({
  run,
  onDeleted,
  className = 'btn-danger',
  label = 'Delete run',
}: {
  run: { id: string; title: string }
  onDeleted: () => void | Promise<void>
  className?: string
  label?: string
}) {
  const del = useServerFn(deleteRun)
  const [busy, setBusy] = useState(false)
  return (
    <button
      type="button"
      className={className}
      data-delete-run
      disabled={busy}
      onClick={async () => {
        if (!confirm(`Delete "${run.title}" and everything recorded for it? This can't be undone.`)) return
        setBusy(true)
        try {
          await del({ data: { runId: run.id } })
          await onDeleted()
        } catch (e) {
          alert(e instanceof Error ? e.message : String(e))
          setBusy(false)
        }
      }}
    >
      {busy ? 'Deleting…' : label}
    </button>
  )
}
