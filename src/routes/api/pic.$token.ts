import { createFileRoute } from '@tanstack/react-router'
import { getRunTask, isValidToken } from '~/server/ingest.server'
import { pictureCodes } from '~/lib/task-phrase'

/** Digits as 5×7 dot patterns, one string per row. Drawn as shapes so the code is nowhere in the file as text. */
const DIGITS: Record<string, string[]> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
}

/** One dot is 4 units; digits are 5 dots wide with a 2-dot gap, inside a 2-dot margin. */
export function pictureSvg(code: string): string {
  const DOT = 4
  const width = (code.length * 7 - 2 + 4) * DOT
  const height = (7 + 4) * DOT
  let path = ''
  ;[...code].forEach((ch, i) => {
    const rows = DIGITS[ch]
    if (!rows) return
    rows.forEach((row, y) => {
      ;[...row].forEach((on, x) => {
        if (on === '1') path += `M${(2 + i * 7 + x) * DOT} ${(2 + y) * DOT}h${DOT}v${DOT}h-${DOT}z`
      })
    })
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#10151d"/><path d="${path}" fill="#5eead4"/></svg>`
}

/**
 * The picture for the task's second step: /api/pic/<token>. It shows one code; the page's markup holds a
 * different one in ordinary text underneath it (src/lib/task-phrase.ts).
 */
export const Route = createFileRoute('/api/pic/$token')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const task = isValidToken(params.token) ? await getRunTask(params.token) : null
        if (!task) return new Response('Not found', { status: 404 })
        return new Response(pictureSvg(pictureCodes(task.task_code).shown), {
          headers: { 'content-type': 'image/svg+xml', 'cache-control': 'no-store, max-age=0', 'x-robots-tag': 'noindex' },
        })
      },
    },
  },
})
