import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { defineConfig } from 'vitest/config'

const root = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  resolve: {
    conditions: ['node', 'import', 'module'],
    alias: {
      '@': root
    }
  },
  test: {
    include: ['test/**/*.test.ts']
  }
})
