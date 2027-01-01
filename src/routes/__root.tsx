/// <reference types="vite/client" />
import { HeadContent, Outlet, Scripts, createRootRoute } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import appCss from '../styles/app.css?url'
import { ErrorView } from '~/components/ErrorView'

const title = 'Agent Stealth Bench — What does a website see when your AI agent takes over?'
const description = 'Give a browser agent a short task and try it yourself. Compare typing, mouse movement and browser signals from real visits.'
const socialImage = new URL('/social-comparison.png', import.meta.env.VITE_SITE_URL || 'https://agent-stealth-bench.vercel.app').href
const imageAlt = 'Human Chrome and Skydive in Chrome matched on 62 of 65 signal statuses. Median key holds were 104.3 ms and 0.4 ms.'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title },
      { name: 'description', content: description },
      { name: 'referrer', content: 'same-origin' },
      { property: 'og:type', content: 'website' },
      { property: 'og:site_name', content: 'Agent Stealth Bench' },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { property: 'og:image', content: socialImage },
      { property: 'og:image:type', content: 'image/png' },
      { property: 'og:image:width', content: '1200' },
      { property: 'og:image:height', content: '630' },
      { property: 'og:image:alt', content: imageAlt },
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'twitter:title', content: title },
      { name: 'twitter:description', content: description },
      { name: 'twitter:image', content: socialImage },
      { name: 'twitter:image:alt', content: imageAlt },
      { name: 'theme-color', content: '#07090c' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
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
