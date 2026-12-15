import { useEffect, useRef, useState } from 'react'
import { useServerFn } from '@tanstack/react-start'
import { updateLabels } from '~/server/data.functions'
import { METHOD_SUGGESTIONS, PRODUCT_SUGGESTIONS, methodNeedsSetup, type TestPath } from '~/lib/suggestions'

export interface LabelValues {
  agent?: string | null
  tool?: string | null
  name?: string | null
}

const field = 'input'

/** Product suggestions first, then this user's own earlier entries, without repeats. */
function productOptions(history: string[]) {
  const seen = new Set<string>()
  return [...PRODUCT_SUGGESTIONS, ...history].filter((p) => {
    const k = p.toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

/**
 * The optional labels. Plain inputs with a datalist: suggestions work with keyboard and touch, and
 * any custom text is accepted. Empty means unspecified.
 */
export function LabelFields({
  path,
  value,
  onChange,
  onBlur,
  products,
  idPrefix,
}: {
  path: TestPath
  value: LabelValues
  onChange: (patch: LabelValues) => void
  onBlur?: () => void
  products: string[]
  idPrefix: string
}) {
  const [methodOpen, setMethodOpen] = useState(!!value.tool?.trim())
  if (path === 'myself') {
    return (
      <div>
        <label className="label" htmlFor={`${idPrefix}-name`}>Name</label>
        <input
          id={`${idPrefix}-name`}
          data-label-name
          className={field}
          value={value.name ?? ''}
          maxLength={120}
          placeholder="Myself"
          onChange={(e) => onChange({ name: e.target.value })}
          onBlur={onBlur}
        />
      </div>
    )
  }
  return (
    <div className="space-y-4">
      <div>
        <label className="label" htmlFor={`${idPrefix}-product`}>Which AI product are you testing?</label>
        <input
          id={`${idPrefix}-product`}
          data-label-product
          className={field}
          list={`${idPrefix}-products`}
          value={value.agent ?? ''}
          maxLength={100}
          placeholder="e.g. ChatGPT"
          autoComplete="off"
          onChange={(e) => onChange({ agent: e.target.value })}
          onBlur={onBlur}
        />
        <datalist id={`${idPrefix}-products`}>
          {productOptions(products).map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
      </div>
      <details open={methodOpen} onToggle={(e) => setMethodOpen(e.currentTarget.open)} data-method-details>
        <summary className="cursor-pointer text-sm text-ink-300 hover:text-ink-100">Testing a specific browsing method?</summary>
        <div className="mt-3">
          <label className="label" htmlFor={`${idPrefix}-method`}>How are you asking your AI to browse?</label>
          <input
            id={`${idPrefix}-method`}
            data-label-method
            className={field}
            list={`${idPrefix}-methods`}
            value={value.tool ?? ''}
            maxLength={100}
            autoComplete="off"
            onChange={(e) => onChange({ tool: e.target.value })}
            onBlur={onBlur}
          />
          <datalist id={`${idPrefix}-methods`}>
            {METHOD_SUGGESTIONS.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
          <p className="mt-1.5 text-xs text-ink-500">Leave blank if you're unsure.</p>
          {methodNeedsSetup(value.tool) && (
            <p className="mt-1.5 text-xs text-warn" data-method-setup-hint>Set this up in your AI before pasting the prompt.</p>
          )}
        </div>
      </details>
    </div>
  )
}

type SaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error' | 'failed'
const MAX_AUTO_RETRIES = 3

function normalize(path: TestPath, v: LabelValues): LabelValues {
  const t = (s: string | null | undefined) => s?.trim() || null
  return path === 'myself' ? { name: t(v.name) } : { agent: t(v.agent), tool: t(v.tool) }
}

/**
 * Editable labels for a setup, saved automatically. Typing is kept locally, so live updates of the
 * page never overwrite it; a failed save retries on its own a few times, then offers a button.
 */
export function SetupLabels({
  subjectId,
  path,
  initial,
  products,
  runCount,
  onSaved,
}: {
  subjectId: string
  path: TestPath
  initial: LabelValues
  products: string[]
  runCount: number
  onSaved?: () => void
}) {
  const save = useServerFn(updateLabels)
  const [value, setValue] = useState<LabelValues>(initial)
  const [state, setState] = useState<SaveState>('idle')
  const [error, setError] = useState<string | null>(null)
  const valueRef = useRef(value)
  const savedKey = useRef(JSON.stringify(normalize(path, initial)))
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const saving = useRef(false)
  const again = useRef(false)
  const attempts = useRef(0)

  useEffect(() => () => clearTimeout(timer.current), [])

  async function flush() {
    clearTimeout(timer.current)
    const next = normalize(path, valueRef.current)
    const key = JSON.stringify(next)
    if (key === savedKey.current) {
      setState((s) => (s === 'pending' ? 'saved' : s))
      return
    }
    if (saving.current) {
      again.current = true
      return
    }
    saving.current = true
    setState('saving')
    try {
      await save({ data: { subjectId, ...next } })
      savedKey.current = key
      attempts.current = 0
      setError(null)
      setState('saved')
      onSaved?.()
    } catch (e) {
      attempts.current += 1
      setError(e instanceof Error ? e.message : 'Network error')
      if (attempts.current < MAX_AUTO_RETRIES) {
        setState('error')
        timer.current = setTimeout(flush, 1500 * attempts.current)
      } else {
        setState('failed')
      }
    } finally {
      saving.current = false
      if (again.current) {
        again.current = false
        void flush()
      }
    }
  }

  function change(patch: LabelValues) {
    const v = { ...valueRef.current, ...patch }
    valueRef.current = v
    setValue(v)
    setState('pending')
    attempts.current = 0
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, 700)
  }

  return (
    <div data-setup-labels>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-display font-semibold">{path === 'myself' ? 'Name this test (optional)' : 'Label this test (optional)'}</h3>
        <SaveStatus state={state} error={error} onRetry={() => { attempts.current = 0; void flush() }} />
      </div>
      <p className="mt-1 text-sm text-ink-400">These labels help you organize and compare your runs. They have no effect on the test or its results.</p>
      <div className="mt-4">
        <LabelFields path={path} value={value} onChange={change} onBlur={() => void flush()} products={products} idPrefix={`labels-${subjectId.slice(0, 8)}`} />
      </div>
      {runCount > 1 && (
        <p className="mt-3 text-xs text-ink-500" data-label-scope>
          Labels belong to this setup, so changes show on all {runCount} of its runs. Each run keeps its own URL, prompt and results.
        </p>
      )}
    </div>
  )
}

function SaveStatus({ state, error, onRetry }: { state: SaveState; error: string | null; onRetry: () => void }) {
  const text: Record<SaveState, string> = {
    idle: '',
    pending: 'Unsaved changes…',
    saving: 'Saving…',
    saved: '✓ Saved',
    error: "Couldn't save. Retrying…",
    failed: "Couldn't save.",
  }
  return (
    <span className={`text-xs ${state === 'error' || state === 'failed' ? 'text-fail' : state === 'saved' ? 'text-pass' : 'text-ink-400'}`} role="status" aria-live="polite" data-save-state={state}>
      {text[state]}
      {state === 'failed' && (
        <>
          {error && <span className="text-ink-500"> ({error})</span>}{' '}
          <button type="button" className="underline hover:text-ink-100" onClick={onRetry}>
            Retry
          </button>
        </>
      )}
    </span>
  )
}
