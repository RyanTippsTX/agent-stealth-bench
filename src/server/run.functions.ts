import { createServerFn } from '@tanstack/react-start'
import { notFound } from '@tanstack/react-router'
import { setResponseHeader } from '@tanstack/react-start/server'
import { capturePageRequest, getRunTask, isValidToken, recordEvent } from './ingest.server'
import { getRequestOrigin } from './request.server'

/**
 * Loader for the public run page. Runs on the server for the initial document request, so the
 * captured headers are the agent's real navigation request.
 */
export const loadRunPage = createServerFn({ method: 'GET' })
  .validator((d: { token: string }) => {
    if (!isValidToken(d?.token)) throw notFound()
    return d
  })
  .handler(async ({ data }) => {
    setResponseHeader('cache-control', 'no-store, max-age=0')
    setResponseHeader('x-robots-tag', 'noindex')
    const task = await getRunTask(data.token)
    if (!task) throw notFound()
    // A completed run is closed: later visits get a notice and record nothing, so they can't change its results.
    if (task.status === 'completed') return { token: data.token, taskCode: '', status: task.status, origin: getRequestOrigin() }
    const snap = await capturePageRequest()
    await recordEvent(data.token, 'server_request', snap as unknown as Record<string, unknown>)
    return { token: data.token, taskCode: task.task_code, status: task.status, origin: getRequestOrigin() }
  })
