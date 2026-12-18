import { useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useEffect, useRef, useState } from 'react'
import { updateRun } from '~/server/data.functions'
import { NOTES_MAX, TITLE_MAX } from '~/lib/types'
import { defaultRunTitle } from '~/lib/prompt'
import { copyText } from './PromptCard'

type HeaderRun = { id: string; number: number; title: string; notes: string | null; prompt: string }

/**
 * The top of a run's page, kept short so the page is mostly about what was observed: the title (✎ renames
 * it in place), then the notes and the prompt as small side-by-side fields (same height; drag a field's
 * corner to see more). Notes save with the Save button or ⌘/Ctrl+Enter.
 */
export function RunHeader({ run, waiting }: { run: HeaderRun; waiting: boolean }) {
  return (
    <div className="space-y-4">
      <RunTitleEdit run={run} />
      <div className="grid gap-4 md:grid-cols-2">
        <RunNotes run={run} />
        <RunPrompt prompt={run.prompt} waiting={waiting} />
      </div>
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

function RunNotes({ run }: { run: HeaderRun }) {
  const save = useSave(run)
  const [value, setValue] = useState(run.notes ?? '')
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)
  const dirty = value.trim() !== (run.notes ?? '')
  const commit = async () => {
    if (!dirty || state === 'saving') return
    setState('saving')
    setError(null)
    try {
      await save({ notes: value })
      setState('saved')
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
        className="input block h-22 resize-y text-sm leading-relaxed"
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

function RunPrompt({ prompt, waiting }: { prompt: string; waiting: boolean }) {
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle')
  const areaRef = useRef<HTMLTextAreaElement>(null)
  return (
    <div data-prompt-card>
      <div className="flex h-7 items-end justify-between gap-2">
        <label className="label" htmlFor="run-prompt">
          Prompt
        </label>
        <div className="mb-1 flex items-center gap-2 text-xs">
          {copy === 'failed' && <span className="text-warn" data-copy-failed>Selected: press ⌘C / Ctrl+C</span>}
          <button
            type="button"
            className={`${waiting ? 'btn-primary' : 'btn-ghost'} px-2.5 py-1 text-xs`}
            data-copy-prompt
            onClick={async () => {
              const ok = await copyText(prompt)
              setCopy(ok ? 'copied' : 'failed')
              if (ok) setTimeout(() => setCopy('idle'), 2000)
              else areaRef.current?.select()
            }}
          >
            {copy === 'copied' ? '✓ Copied' : 'Copy prompt'}
          </button>
        </div>
      </div>
      <textarea
        id="run-prompt"
        ref={areaRef}
        readOnly
        rows={3}
        value={prompt}
        onFocus={(e) => e.currentTarget.select()}
        className="input block h-22 resize-y bg-ink-950 font-mono text-xs leading-relaxed text-ink-300"
        data-prompt-text
      />
    </div>
  )
}
