import { Outlet, createFileRoute } from '@tanstack/react-router'

/**
 * The bench pages. No login required: a visitor's tests belong to a guest id (an httpOnly cookie)
 * until they log in, when the tests move to their account.
 */
export const Route = createFileRoute('/_app')({
  component: () => <Outlet />,
})
