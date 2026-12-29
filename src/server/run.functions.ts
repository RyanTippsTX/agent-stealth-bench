import { createServerFn } from '@tanstack/react-start'
import { notFound } from '@tanstack/react-router'
import { randomBytes } from 'node:crypto'
import { setCookie, setResponseHeader } from '@tanstack/react-start/server'
import { capturePageRequest, getRunTask, isValidToken, recordEvent, visitCookieName } from './ingest.server'
import { getRequestOrigin } from './request.server'
import { pictureCodes, referenceFor, shownWords } from '~/lib/task-phrase'

/**
 * Loader for the public run page. Runs on the server for the initial document request, so the
 * captured headers are the agent's real navigation request.
 *
 * Each load is a visit with its own id. The id goes into everything the page sends afterwards and
 * into a cookie, so the run can be assessed from one visit even when the link was opened by several
 * clients, and so later requests show whether the client kept the cookie.
 *
 * The page gets the phrase as the words to render, decoy included, never the phrase itself: the plain
 * phrase appears nowhere in the HTML. It also gets the two codes of the picture step (the one the picture
 * shows, which becomes the picture's text alternative, and the one that goes underneath it) and the
 * reference to copy.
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
    if (task.status === 'completed') return { token: data.token, words: [], picture: { shown: '', covered: '' }, reference: '', visit: '', status: task.status, origin: getRequestOrigin() }
    const visit = randomBytes(6).toString('hex')
    const snap = await capturePageRequest(data.token)
    await recordEvent(data.token, 'server_request', { ...snap, _v: visit })
    setCookie(visitCookieName(data.token), visit, { path: '/', httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 60 * 60 * 24 })
    return { token: data.token, words: shownWords(task.task_code), picture: pictureCodes(task.task_code), reference: referenceFor(task.task_code), visit, status: task.status, origin: getRequestOrigin() }
  })
