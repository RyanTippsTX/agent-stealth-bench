import { createFileRoute, redirect } from '@tanstack/react-router'

/** /demo moved to /signals. Kept as a redirect so old links don't 404. */
export const Route = createFileRoute('/demo')({
  beforeLoad: () => {
    throw redirect({ to: '/signals', statusCode: 301, headers: { 'x-robots-tag': 'noindex' } })
  },
  head: () => ({ meta: [{ name: 'robots', content: 'noindex, nofollow' }] }),
})
