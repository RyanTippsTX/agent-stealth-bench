import { useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useState } from 'react'
import { updateRun } from '~/server/data.functions'
import { NOTES_MAX, TITLE_MAX } from '~/lib/types'
import { defaultRunTitle } from '~/lib/prompt'

/** Editable title + notes of one run, with saving. An empty title goes back to "Run #N". */
export function useRunFields(run: { id: string; number: number; title: string; notes: string | null }) {
  const save = useServerFn(updateRun)
  const router = useRouter()
  const [title, setTitle] = useState(run.title)
  const [notes, setNotes] = useState(run.notes ?? '')
  const [saved, setSaved] = useState({ title: run.title, notes: run.notes ?? '' })
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)
  const dirty = title.trim() !== saved.title || notes.trim() !== saved.notes

  async function flush(): Promise<boolean> {
    if (!dirty) return true
    setState('saving')
    setError(null)
    try {
      const res = await save({ data: { runId: run.id, title, notes } })
      const next = { title: res.title, notes: res.notes ?? '' }
      setSaved(next)
      setTitle(next.title)
      setNotes(next.notes)
      setState('saved')
      await router.invalidate()
      return true
    } catch (e) {
      setState('error')
      setError(e instanceof Error ? e.message : 'Could not save')
      return false
    }
  }

  return { title, setTitle, notes, setNotes, dirty, state, error, flush, placeholder: defaultRunTitle(run.number) }
}

export type RunFieldsState = ReturnType<typeof useRunFields>

export function RunFields({ f, idPrefix, notesRows = 4 }: { f: RunFieldsState; idPrefix: string; notesRows?: number }) {
  return (
    <div className="grid gap-4" data-run-fields>
      <div>
        <label className="label" htmlFor={`${idPrefix}-title`}>Title</label>
        <input
          id={`${idPrefix}-title`}
          data-run-title-input
          className="input"
          value={f.title}
          maxLength={TITLE_MAX}
          placeholder={f.placeholder}
          onChange={(e) => f.setTitle(e.target.value)}
        />
      </div>
      <div>
        <label className="label" htmlFor={`${idPrefix}-notes`}>
          Notes <span className="normal-case tracking-normal text-ink-500">(optional, e.g. paste your agent's report here)</span>
        </label>
        <textarea
          id={`${idPrefix}-notes`}
          data-run-notes-input
          className="input resize-y font-mono"
          rows={notesRows}
          maxLength={NOTES_MAX}
          value={f.notes}
          onChange={(e) => f.setNotes(e.target.value)}
        />
      </div>
      {f.error && <p className="text-sm text-fail" role="alert">{f.error}</p>}
    </div>
  )
}

export function SaveStatus({ f }: { f: RunFieldsState }) {
  if (f.state === 'saving') return <span className="text-sm text-ink-400">Saving…</span>
  if (f.dirty) return <span className="text-sm text-ink-400">Unsaved changes</span>
  if (f.state === 'saved') return <span className="text-sm text-pass" data-run-saved>✓ Saved</span>
  return null
}
