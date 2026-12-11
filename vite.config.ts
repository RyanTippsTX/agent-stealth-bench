import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import { defineConfig } from 'vite'
import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { nitro } from 'nitro/vite'

export default defineConfig({
  server: { port: 3000 },
  resolve: { tsconfigPaths: true },
  // nitro auto-selects the `vercel` preset when building on Vercel (VERCEL=1)
  plugins: [tailwindcss(), tanstackStart(), nitro(), viteReact()],
})
