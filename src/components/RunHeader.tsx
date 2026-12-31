import { useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useEffect, useRef, useState } from 'react'
import { updateRun } from '~/server/data.functions'
import { NOTES_MAX, TITLE_MAX } from '~/lib/types'
import { defaultRunTitle } from '~/lib/prompt'
import { copyText } from './PromptCard'
import { noteCopied } from '~/lib/watch'
import { useReload } from '~/hooks/useReload'
import { RowMenu } from './RowMenu'
import { useDeleteRun } from './DeleteRunButton'

type HeaderRun = { id: string; number: number; title: string; notes: string | null; prompt: string }

/**
 * A run's page header and side column: the title (its ⋯ menu renames it in place or deletes the run) spans the page; the notes and
 * the prompt are small fields in the side column (drag a field's corner to see more). Notes save with
 * the Save button or ⌘/Ctrl+Enter.
 */
export function RunFields({ run, waiting }: { run: HeaderRun; waiting: boolean }) {
  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-1">
      <RunNotes run={run} />
      <RunPrompt prompt={run.prompt} runId={run.id} waiting={waiting} />
    </div>
  )
}

function useSave(run: HeaderRun) {
  const save = useServerFn(updateRun)
  const reload = useReload()
  return async (data: { title?: string; notes?: string }) => {
    await save({ data: { runId: run.id, ...data } })
    await reload()
  }
}

export function RunTitleEdit({ run }: { run: HeaderRun }) {
  const save = useSave(run)
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(run.title)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const router = useRouter()
  const { open: openDelete, dialog } = useDeleteRun(run, () => router.navigate({ to: '/dashboard' }))
  useEffect(() => {
    // after the menu closes and hands focus back to its button
    if (editing) requestAnimationFrame(() => inputRef.current?.select())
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
          className="input -ml-2 w-full max-w-2xl px-2 py-0.5 font-display text-3xl font-semibold tracking-tight sm:text-4xl"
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
    <div className="flex items-start gap-2">
      <h1 className="min-w-0 font-display text-3xl font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-4xl" data-run-title>
        {run.title}
      </h1>
      <RowMenu
        label={`More actions for ${run.title}`}
        className="mt-0.5 mr-0! h-8! w-8! sm:mt-1"
        items={[
          {
            label: 'Rename',
            onSelect: () => {
              setValue(run.title)
              setEditing(true)
            },
            data: 'data-rename-run',
          },
          { label: 'Delete run…', onSelect: openDelete, danger: true, data: 'data-delete-run' },
        ]}
      />
      {dialog}
    </div>
  )
}

/** `tall`: in the phone drawer, where there's room for a bigger field. */
export function RunNotes({
  run,
  tall = false,
  onDirty,
  onSaved,
}: {
  run: HeaderRun
  tall?: boolean
  onDirty?: (dirty: boolean) => void
  /** after a successful save (the phone drawer closes itself) */
  onSaved?: () => void
}) {
  const save = useSave(run)
  const [value, setValue] = useState(run.notes ?? '')
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)
  const dirty = value.trim() !== (run.notes ?? '')
  useEffect(() => onDirty?.(dirty), [dirty])
  const commit = async () => {
    if (!dirty || state === 'saving') return
    setState('saving')
    setError(null)
    try {
      await save({ notes: value })
      setState('saved')
      onSaved?.()
      setTimeout(() => setState((s) => (s === 'saved' ? 'idle' : s)), 2500)
    } catch (e) {
      setState('error')
      setError(e instanceof Error ? e.message : 'Could not save')
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void commit()
      }}
      data-run-notes
    >
      <div className="flex h-7 items-end justify-between gap-2">
        <label className="label" htmlFor="run-notes">
          Notes
        </label>
        <div className="mb-1 flex items-center gap-2 text-xs">
          {state === 'saved' && !dirty && <span className="text-pass" data-run-saved>✓ Saved</span>}
          {error && <span className="text-fail" role="alert">{error}</span>}
          {dirty && (
            <>
              <button type="button" className="cursor-pointer text-ink-400 hover:text-ink-100" onClick={() => setValue(run.notes ?? '')}>
                Cancel
              </button>
              <button type="submit" className="btn-primary px-2.5 py-1 text-xs" disabled={state === 'saving'} data-run-save>
                {state === 'saving' ? 'Saving…' : 'Save'}
              </button>
            </>
          )}
        </div>
      </div>
      <textarea
        id="run-notes"
        className={`input block resize-y text-sm leading-relaxed ${tall ? 'h-48' : 'h-22'}`}
        rows={3}
        maxLength={NOTES_MAX}
        value={value}
        placeholder="Add notes, e.g. paste your agent's report here"
        data-run-notes-input
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            void commit()
          }
        }}
      />
    </form>
  )
}

/**
 * The prompt as a read-only code block with a Copy button in its corner (docs-site style). Selection is
 * all or nothing: clicking the text selects the whole prompt, so a manual copy can't grab part of it.
 * Sized to its text, so the whole prompt shows without scrolling; its corner still drags.
 */
export function RunPrompt({ prompt, runId, waiting, tall = false }: { prompt: string; runId: string; waiting: boolean; tall?: boolean }) {
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle')
  const boxRef = useRef<HTMLDivElement>(null)
  const selectAll = () => {
    const el = boxRef.current
    if (!el) return
    const range = document.createRange()
    range.selectNodeContents(el)
    const sel = window.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(range)
  }
  return (
    <div data-prompt-card>
      <div className="flex h-7 items-end">
        <span className="label" id="run-prompt-label">
          Prompt
        </span>
      </div>
      <div className="relative">
        <div
          ref={boxRef}
          role="textbox"
          aria-readonly
          aria-multiline
          aria-labelledby="run-prompt-label"
          tabIndex={0}
          className={`${tall ? 'min-h-48' : 'min-h-14'} resize-y overflow-auto rounded-lg border border-ink-600 bg-ink-950 px-3 py-2 font-mono text-xs leading-relaxed whitespace-pre-wrap text-ink-300 [overflow-wrap:anywhere] focus:border-signal focus:outline-none`}
          data-prompt-text
        >
          {/* keeps the first lines clear of the Copy button */}
          <span aria-hidden className="float-right ml-2 h-6 w-18 select-none" />
          {prompt}
        </div>
        <button
          type="button"
          className={`absolute top-1.5 right-1.5 inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium shadow-sm focus-visible:outline-2 focus-visible:outline-signal ${
            copy === 'copied'
              ? 'border-pass/40 bg-ink-900 text-pass'
              : waiting
                ? 'border-transparent bg-signal text-ink-950 hover:bg-signal/90'
                : 'border-ink-600 bg-ink-850 text-ink-200 hover:border-ink-500 hover:text-ink-100'
          }`}
          data-copy-prompt
          onClick={async () => {
            const ok = await copyText(prompt)
            if (ok) noteCopied(runId)
            setCopy(ok ? 'copied' : 'failed')
            if (ok) setTimeout(() => setCopy('idle'), 2000)
            else selectAll()
          }}
        >
          {copy === 'copied' ? (
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="m3.5 8.5 3 3 6-7" />
            </svg>
          ) : (
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden>
              <rect x="5.5" y="1.5" width="5" height="2.5" rx="0.75" />
              <path d="M10.5 2.75h1A1.5 1.5 0 0 1 13 4.25v8.5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 12.75v-8.5a1.5 1.5 0 0 1 1.5-1.5h1" />
            </svg>
          )}
          {copy === 'copied' ? 'Copied' : 'Copy'}
        </button>
      </div>
      {copy === 'failed' && (
        <p className="mt-1 text-xs text-warn" role="alert" data-copy-failed>
          Couldn't copy automatically. The prompt is selected: press ⌘C (Ctrl+C on Windows).
        </p>
      )}
    </div>
  )
}
