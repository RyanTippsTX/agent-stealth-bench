import { useServerFn } from '@tanstack/react-start'
import { useRef, useState } from 'react'
import { deleteRun } from '~/server/data.functions'

/**
 * The delete confirmation for one run: a small modal where Enter deletes and Escape, Cancel or the
 * backdrop backs out. Returns `open()` and the dialog to render (anywhere: it shows in the top layer).
 */
export function useDeleteRun(run: { id: string; title: string }, onDeleted: () => void | Promise<void>) {
  const del = useServerFn(deleteRun)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const open = () => {
    setError(null)
    dialogRef.current?.showModal()
    confirmRef.current?.focus()
  }
  const close = () => dialogRef.current?.close()
  const confirm = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await del({ data: { runId: run.id } })
      close()
      await onDeleted()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const dialog = (
    <dialog
      ref={dialogRef}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-ink-700 bg-ink-900 p-0 text-left font-normal text-ink-100 shadow-2xl shadow-black/60 backdrop:bg-black/60"
      aria-labelledby={`delete-${run.id}-title`}
      data-delete-dialog
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
      onKeyDown={(e) => {
        // Enter deletes, unless focus is on Cancel (then Enter cancels, like any button)
        if (e.key === 'Enter' && !(e.target as HTMLElement).closest('[data-delete-cancel]')) {
          e.preventDefault()
          void confirm()
        }
      }}
    >
      <div className="p-5 sm:p-6">
        <h2 id={`delete-${run.id}-title`} className="font-display text-lg font-semibold">
          Delete this run?
        </h2>
        <p className="mt-2 text-sm text-ink-300">
          <span className="font-medium text-ink-100">{run.title}</span> and everything recorded for it will be deleted. This can't be undone.
        </p>
        {error && (
          <p className="mt-2 text-sm text-fail" role="alert">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={close} data-delete-cancel>
            Cancel
          </button>
          <button
            ref={confirmRef}
            type="button"
            className="btn inline-flex items-center gap-2 bg-red-500 text-white hover:bg-red-400"
            disabled={busy}
            onClick={() => void confirm()}
            data-delete-confirm
          >
            {busy ? 'Deleting…' : 'Delete'}
            {!busy && <kbd className="rounded border border-white/30 px-1 font-sans text-[10px] leading-4 text-white/80">↵</kbd>}
          </button>
        </div>
      </div>
    </dialog>
  )

  return { open, dialog }
}

/** A button that asks for confirmation (see useDeleteRun), deletes the run, then calls onDeleted. */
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
  const { open, dialog } = useDeleteRun(run, onDeleted)
  return (
    <>
      <button type="button" className={className} data-delete-run onClick={open}>
        {label}
      </button>
      {dialog}
    </>
  )
}
