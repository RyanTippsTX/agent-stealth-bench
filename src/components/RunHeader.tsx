import { useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useEffect, useRef, useState } from 'react'
import { updateRun } from '~/server/data.functions'
import { NOTES_MAX, TITLE_MAX } from '~/lib/types'
import { defaultRunTitle } from '~/lib/prompt'
import { PromptBox } from './PromptCard'

type HeaderRun = { id: string; number: number; title: string; notes: string | null; prompt: string }

/**
 * The top of a run's page, kept short so the page is mostly about what was observed: the title (✎ renames
 * it in place), the notes as plain text (edited in place), and the prompt behind a one-line disclosure
 * that starts open only while the run still waits for its visit.
 */
export function RunHeader({ run, waiting }: { run: HeaderRun; waiting: boolean }) {
  return (
    <div className="space-y-3">
      <RunTitleEdit run={run} />
      <RunNotes run={run} />
      <PromptDisclosure prompt={run.prompt} defaultOpen={waiting} />
    </div>
  )
}

function useSave(run: HeaderRun) {
  const save = useServerFn(updateRun)
  const router = useRouter()
  return async (data: { title?: string; notes?: string }) => {
    await save({ data: { runId: run.id, ...data } })
    await router.invalidate()
  }
}

function RunTitleEdit({ run }: { run: HeaderRun }) {
  const save = useSave(run)
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(run.title)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (editing) inputRef.current?.select()
  }, [editing])
  const commit = async () => {
    if (busy) return
    if (value.trim() === run.title) return setEditing(false)
    setBusy(true)
    setError(null)
    try {
      await save({ title: value })
      setEditing(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }
  if (editing)
    return (
      <div>
        <input
          ref={inputRef}
          className="input -ml-2 w-full max-w-2xl px-2 py-0.5 font-display text-3xl font-semibold tracking-tight"
          value={value}
          maxLength={TITLE_MAX}
          placeholder={defaultRunTitle(run.number)}
          disabled={busy}
          aria-label="Run name"
          data-run-title-input
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void commit()
            } else if (e.key === 'Escape') {
              setValue(run.title)
              setEditing(false)
            }
          }}
          onBlur={() => void commit()}
        />
        {error && <p className="mt-1 text-sm text-fail" role="alert">{error}</p>}
      </div>
    )
  return (
    <div className="flex items-center gap-2">
      <h1 className="min-w-0 font-display text-3xl font-semibold tracking-tight [overflow-wrap:anywhere]" data-run-title>
        {run.title}
      </h1>
      <button
        type="button"
        className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-md text-ink-500 hover:bg-ink-800 hover:text-ink-100 focus-visible:outline-2 focus-visible:outline-signal"
        aria-label="Rename"
        data-rename-run
        onClick={() => {
          setValue(run.title)
          setEditing(true)
        }}
      >
        <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden>
          <path d="M11.2 2.3a1.4 1.4 0 0 1 2 0l.5.5a1.4 1.4 0 0 1 0 2L6 12.5 2.8 13.2l.7-3.2z" />
          <path d="M10 3.5 12.5 6" />
        </svg>
      </button>
    </div>
  )
}

const LONG_NOTES = 280

function RunNotes({ run }: { run: HeaderRun }) {
  const save = useSave(run)
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(run.notes ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const areaRef = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (editing) areaRef.current?.focus()
  }, [editing])
  const link = 'cursor-pointer text-sm text-ink-400 hover:text-signal focus-visible:outline-2 focus-visible:outline-signal rounded'

  if (editing)
    return (
      <form
        className="max-w-3xl"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setError(null)
          try {
            await save({ notes: value })
            setEditing(false)
            setSaved(true)
            setTimeout(() => setSaved(false), 2500)
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not save')
          } finally {
            setBusy(false)
          }
        }}
      >
        <textarea
          ref={areaRef}
          className="input resize-y font-mono text-sm"
          rows={5}
          maxLength={NOTES_MAX}
          value={value}
          placeholder="Optional, e.g. paste your agent's report here"
          aria-label="Notes"
          data-run-notes-input
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setValue(run.notes ?? '')
              setEditing(false)
            }
          }}
        />
        <div className="mt-2 flex items-center gap-2">
          <button type="submit" className="btn-primary py-1.5" disabled={busy} data-run-save>
            {busy ? 'Saving…' : 'Save notes'}
          </button>
          <button
            type="button"
            className="btn-ghost py-1.5"
            onClick={() => {
              setValue(run.notes ?? '')
              setEditing(false)
            }}
          >
            Cancel
          </button>
          {error && <span className="text-sm text-fail" role="alert">{error}</span>}
        </div>
      </form>
    )

  const edit = () => {
    setValue(run.notes ?? '')
    setEditing(true)
  }
  if (!run.notes)
    return (
      <div className="flex items-center gap-3">
        <button type="button" className={link} onClick={edit} data-edit-notes>
          + Add notes
        </button>
        {saved && <span className="text-sm text-pass" data-run-saved>✓ Saved</span>}
      </div>
    )
  const long = run.notes.length > LONG_NOTES || run.notes.split('\n').length > 4
  return (
    <div className="max-w-3xl" data-run-notes>
      <p className={`whitespace-pre-line text-sm leading-relaxed text-ink-300 [overflow-wrap:anywhere] ${long && !expanded ? 'line-clamp-3' : ''}`}>{run.notes}</p>
      <div className="mt-1 flex items-center gap-3">
        {long && (
          <button type="button" className={link} onClick={() => setExpanded((x) => !x)}>
            {expanded ? 'Show less' : 'Show all'}
          </button>
        )}
        <button type="button" className={link} onClick={edit} data-edit-notes>
          Edit notes
        </button>
        {saved && <span className="text-sm text-pass" data-run-saved>✓ Saved</span>}
      </div>
    </div>
  )
}

function PromptDisclosure({ prompt, defaultOpen }: { prompt: string; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="max-w-3xl" data-prompt-disclosure>
      <button
        type="button"
        className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded text-left text-sm text-ink-400 hover:text-ink-100 focus-visible:outline-2 focus-visible:outline-signal"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        data-prompt-toggle
      >
        <svg viewBox="0 0 16 16" className={`h-3 w-3 shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} fill="currentColor" aria-hidden>
          <path d="M6 3.5 10.5 8 6 12.5z" />
        </svg>
        <span className="shrink-0">Prompt</span>
        {!open && <span className="truncate text-ink-600">{prompt.split('\n')[0]}</span>}
      </button>
      {open && (
        <div className="mt-2">
          <PromptBox prompt={prompt} primary={defaultOpen} />
        </div>
      )}
    </div>
  )
}
