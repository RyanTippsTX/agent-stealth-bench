import { useEffect, useState, type ComponentProps } from 'react'
import { copyText } from './PromptCard'

type CopyProps = Omit<ComponentProps<'button'>, 'onClick' | 'children'> & {
  text: string | (() => string)
  label?: string
  copiedLabel?: string
}

/** In browsers that block the clipboard, offer the same value for manual copying. */
export function CopyButton({ text, label = 'Copy', copiedLabel = '✓ Copied', className = 'btn-ghost py-1.5', ...props }: CopyProps) {
  const [result, setResult] = useState<'copied' | { manual: string } | null>(null)
  useEffect(() => {
    if (result !== 'copied') return
    const timer = window.setTimeout(() => setResult(null), 2500)
    return () => window.clearTimeout(timer)
  }, [result])

  return (
    <>
      <button
        {...props}
        type="button"
        className={className}
        aria-live="polite"
        onClick={async () => {
          const value = typeof text === 'string' ? text : text()
          setResult((await copyText(value)) ? 'copied' : { manual: value })
        }}
      >
        {result === 'copied' ? copiedLabel : label}
      </button>
      {result && result !== 'copied' && (
        <label className="mt-2 block w-full text-xs text-ink-200">
          <span role="status">Automatic copy was blocked. Select and copy the text below.</span>
          <textarea readOnly data-manual-copy className="input mt-2 block font-mono" rows={3} value={result.manual} onFocus={(e) => e.currentTarget.select()} />
        </label>
      )}
    </>
  )
}
