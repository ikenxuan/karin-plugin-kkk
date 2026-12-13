import { createHash } from 'node:crypto'
import { open, readdir } from 'node:fs/promises'
import { extname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { isGitLfsPointer } from '../lib/home-asset-integrity'
import versions from '../lib/home-asset-versions.json'

const assetRoot = fileURLToPath(new URL('../public/home-world/', import.meta.url))
const binaryExtensions = new Set(['.avif', '.bin', '.jpg', '.js', '.ktx2', '.wasm', '.webp'])
const pointers: string[] = []
const outdatedVersions: string[] = []

async function inspectDirectory(directory: string) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name)
    if (entry.isDirectory()) {
      await inspectDirectory(path)
      continue
    }
    if (!entry.isFile() || !binaryExtensions.has(extname(entry.name))) continue

    const file = await open(path, 'r')
    try {
      const prefix = Buffer.alloc(128)
      const { bytesRead } = await file.read(prefix, 0, prefix.length, 0)
      const asset = `/home-world/${relative(assetRoot, path).replaceAll('\\', '/')}`
      if (isGitLfsPointer(prefix.subarray(0, bytesRead))) {
        pointers.push(asset)
        continue
      }
      const version = (versions as Record<string, string>)[asset]
      if (version) {
        const hash = createHash('sha256')
        if (extname(path) === '.js') {
          hash.update((await file.readFile('utf8')).replaceAll('\r\n', '\n'))
        } else {
          for await (const chunk of file.createReadStream({ start: 0, autoClose: false })) hash.update(chunk)
        }
        const actual = hash.digest('hex').slice(0, 12)
        if (actual !== version) outdatedVersions.push(`${asset}: ${version} -> ${actual}`)
      }
    } finally {
      await file.close()
    }
  }
}

await inspectDirectory(assetRoot)

if (pointers.length > 0) {
  throw new Error(
    [
      'Home world assets are Git LFS pointer files, not the binary objects:',
      ...pointers.map((path) => `  - ${path}`),
      'Enable Git Large File Storage in the Vercel project under Settings > Git, then redeploy.'
    ].join('\n')
  )
}

if (outdatedVersions.length > 0) {
  throw new Error(`Update lib/home-asset-versions.json for changed home world assets:\n${outdatedVersions.join('\n')}`)
}
