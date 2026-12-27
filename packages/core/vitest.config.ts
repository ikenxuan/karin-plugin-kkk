import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { defineConfig } from 'vitest/config'

const root = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  resolve: {
    // 与生产构建一致，直接测试子模块源码，避免旧 dist 掩盖 SDK 更新。
    conditions: ['node', 'import', 'module'],
    alias: {
      '@': path.resolve(root, 'src'),
      '@template': path.resolve(root, 'ktr'),
      '@ikenxuan/amagi': path.resolve(root, '../amagi/packages/core/src/index.ts'),
      amagi: path.resolve(root, '../amagi/packages/core/src')
    }
  },
  test: {
    include: ['test/**/*.test.{ts,tsx}']
  }
})
