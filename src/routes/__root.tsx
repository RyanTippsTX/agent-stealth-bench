/// <reference types="vite/client" />
import { HeadContent, Outlet, Scripts, createRootRouteWithContext } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import appCss from '../styles/app.css?url'
import { fetchUser } from '~/server/auth.functions'
import type { SessionUser } from '~/lib/types'
import { ErrorView } from '~/components/ErrorView'

export const Route = createRootRouteWithContext<{ user?: SessionUser | null }>()({
  beforeLoad: async ({ location }) => {
    // The public run page never needs the session; skip the auth round trip there.
    if (location.pathname.startsWith('/r/')) return { user: null }
    const user = await fetchUser()
    return { user }
  },
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'Agent Stealth Bench — which AI agents get caught as bots?' },
      {
        name: 'description',
        content:
          'Benchmark AI agents and browser tools against real bot-detection signals, and learn how websites can tell.',
      },
      { name: 'theme-color', content: '#07090c' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
      { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
      { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossOrigin: 'anonymous' },
      {
        rel: 'stylesheet',
        href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&family=Space+Grotesk:wght@500;600;700&display=swap',
      },
    ],
  }),
  errorComponent: ({ error }) => (
    <RootDocument>
      <ErrorView error={error} />
    </RootDocument>
  ),
  component: () => (
    <RootDocument>
      <Outlet />
    </RootDocument>
  ),
})

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
