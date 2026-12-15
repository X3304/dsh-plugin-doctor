import { readFileSync, writeFileSync } from 'node:fs'
import { isRecord } from './rules/shared.js'
import { subpathExports } from './rules/dsh.js'

/**
 * Safe, opt-in rewrites — the only mutations the doctor performs, and only with
 * `--fix`. Each fix is idempotent and confined to `package.json`; nothing here
 * touches source files or the patch YAML, because a wrong rewrite there breaks
 * a boot instead of a lint.
 */

function readManifest(ctx) {
  if (ctx.manifest !== null) return ctx.manifest
  const text = readFileSync(ctx.packageJsonPath, 'utf8')
  return JSON.parse(text)
}

function writeManifest(ctx, manifest) {
  writeFileSync(ctx.packageJsonPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
}

const fixers = {
  'exports-package-json': {
    description: 'add "./package.json" to the export map',
    canApply(ctx) {
      return isRecord(ctx.manifest) && isRecord(ctx.manifest.exports)
    },
    apply(ctx) {
      const manifest = readManifest(ctx)
      const map = subpathExports(manifest)
      if (map === null || map['./package.json'] !== undefined) return false
      const exportsValue = manifest.exports
      const isSubpathMap = isRecord(exportsValue) && Object.keys(exportsValue).every((key) => key.startsWith('.'))
      if (!isSubpathMap) return false
      manifest.exports['./package.json'] = './package.json'
      writeManifest(ctx, manifest)
      return true
    },
  },
  'files-add-artifact': {
    description: 'add a runtime artifact to the files allowlist',
    canApply(ctx) {
      return isRecord(ctx.manifest) && Array.isArray(ctx.manifest.files)
    },
    apply(ctx, issue) {
      const path = issue.fix?.path
      if (typeof path !== 'string' || path === '') return false
      const manifest = readManifest(ctx)
      if (!Array.isArray(manifest.files)) return false
      if (manifest.files.includes(path)) return false
      const covered = manifest.files.some((entry) => typeof entry === 'string' && entry !== '' && !entry.includes('*')
        && (path === entry.replace(/\/$/, '') || path.startsWith(`${entry.replace(/\/$/, '')}/`)))
      if (covered) return false
      manifest.files.push(path)
      writeManifest(ctx, manifest)
      return true
    },
  },
}

/**
 * Apply every fixable issue. Returns the applied fixes so the caller can print
 * exactly what changed.
 */
export function applyFixes(ctx, issues) {
  const applied = []
  const failed = []
  const seen = new Set()
  for (const issue of issues) {
    const id = issue.fix?.id
    if (typeof id !== 'string') continue
    const fixer = fixers[id]
    if (fixer === undefined) continue
    if (!fixer.canApply(ctx)) {
      failed.push({ issue, reason: 'not applicable to this manifest shape' })
      continue
    }
    const key = `${id}\u0000${issue.fix?.path ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    try {
      if (fixer.apply(ctx, issue)) applied.push({ issue, description: fixer.description })
    } catch (error) {
      failed.push({ issue, reason: error instanceof Error ? error.message : String(error) })
    }
  }
  return { applied, failed }
}

export { fixers }
