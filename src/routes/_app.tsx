import { Outlet, createFileRoute } from '@tanstack/react-router'

/** The pages for your runs. No login: a visitor's runs belong to an anonymous user id in an httpOnly cookie. */
export const Route = createFileRoute('/_app')({
  head: () => ({ meta: [{ name: 'robots', content: 'noindex, nofollow' }] }),
  component: () => <Outlet />,
})
