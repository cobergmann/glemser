/**
 * Lets plain `node` run the project's TypeScript.
 *
 * Node 24 strips types by itself, but it does not know the `@/…` alias from
 * tsconfig, and it insists on file extensions that the rest of the codebase
 * does not write. This maps both. It exists so the seed command needs no extra
 * dependency and no build step; a runner such as vite-node or tsx would do the
 * same job if one is ever added.
 */

import { registerHooks } from 'node:module'
import { statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(import.meta.dirname, '..')

function isFile(candidate) {
  try {
    return statSync(candidate).isFile()
  } catch {
    return false
  }
}

function resolveSource(base) {
  const candidates = [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]
  return candidates.find(isFile) ?? null
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const found = resolveSource(path.join(ROOT, specifier.slice(2)))
      if (found) return { url: pathToFileURL(found).href, shortCircuit: true }
    }

    if (specifier.startsWith('.') && context.parentURL?.startsWith('file:')) {
      const from = path.dirname(fileURLToPath(context.parentURL))
      const found = resolveSource(path.resolve(from, specifier))
      if (found) return { url: pathToFileURL(found).href, shortCircuit: true }
    }

    return nextResolve(specifier, context)
  },
})
