import { defineConfig } from 'vitest/config'

// Unit tests only need the `~/` alias, not the app's Start / Nitro / Tailwind plugins.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: { include: ['src/**/*.test.ts'] },
})
