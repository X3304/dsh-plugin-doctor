import { isRecord } from './shared.js'

/** Subpath → export target map, normalising the string / conditions-object shapes. */
export function subpathExports(manifest) {
  const value = manifest?.exports
  if (value === undefined || value === null) return null
  if (typeof value === 'string' || Array.isArray(value)) return { '.': value }
  if (!isRecord(value)) return null
  const keys = Object.keys(value)
  if (keys.length === 0) return null
  return keys.every((key) => key.startsWith('.')) ? value : { '.': value }
}

/** First relative path inside an export target, or `null`. */
export function exportTargetPath(target) {
  if (typeof target === 'string') return target.startsWith('./') ? target : null
  if (Array.isArray(target)) {
    for (const item of target) {
      const found = exportTargetPath(item)
      if (found !== null) return found
    }
    return null
  }
  if (isRecord(target)) {
    for (const item of Object.values(target)) {
      const found = exportTargetPath(item)
      if (found !== null) return found
    }
  }
  return null
}

function dshSection(ctx) {
  return isRecord(ctx.manifest?.dsh) ? ctx.manifest.dsh : null
}

function bundleSection(ctx) {
  const dsh = dshSection(ctx)
  return dsh !== null && isRecord(dsh.bundle) ? dsh.bundle : null
}

function clientSection(ctx) {
  const dsh = dshSection(ctx)
  return dsh !== null && isRecord(dsh.client) ? dsh.client : null
}

export const dshRules = [
  {
    id: 'dsh/section',
    title: 'Manifest declares a dsh section',
    severity: 'error',
    description: 'Without a `dsh` object the package is only a plain dependency: no bundle patch is applied and no client half is mounted.',
    check(ctx) {
      if (ctx.manifest === null) return []
      if (isRecord(ctx.manifest.dsh)) return []
      return [{
        message: 'package.json has no `dsh` object',
        file: 'package.json',
        hint: 'Declare `dsh.bundle.patch` for a host plugin, or `dsh.client` for a pure-UI plugin.',
      }]
    },
  },
  {
    id: 'dsh/bundle-patch-declared',
    title: 'Bundle patch is declared where the loader looks',
    severity: 'error',
    description: '`dsh.bundle.patch` is the package\'s own declaration of its cordis patch layer. The loader also probes a conventional `cordis.patch.yml`, but the market layer check reads the explicit field.',
    check(ctx) {
      const dsh = dshSection(ctx)
      if (dsh === null) return []
      const declared = ctx.patchPaths()
      const hasBundle = isRecord(dsh.bundle)
      const hasClient = isRecord(dsh.client)
      const conventional = ctx.exists(ctx.conventionalPatchPath)
      const issues = []

      if (hasBundle) {
        if (declared.length === 0 && !conventional) {
          issues.push({
            severity: 'error',
            message: '`dsh.bundle` declares no patch and no cordis.patch.yml exists — the profile will fail to boot',
            file: 'package.json',
            hint: 'Add `"dsh": { "bundle": { "patch": "./cordis.patch.yml" } }` and the patch file itself.',
          })
        } else if (declared.length === 0) {
          issues.push({
            severity: 'warn',
            message: '`dsh.bundle` does not declare `patch`; only the conventional cordis.patch.yml is found',
            file: 'package.json',
            hint: 'Declare it explicitly: `"bundle": { "patch": "./cordis.patch.yml" }`. The loader probes the convention, but explicit declarations are what tooling reads.',
          })
        }
      } else if (hasClient) {
        issues.push({
          message: 'client-only plugin: no `dsh.bundle`, so it never enters the profile bundle layer (the market shim-mounts it)',
          file: 'package.json',
        })
      } else {
        issues.push({
          severity: 'warn',
          message: '`dsh` declares neither `bundle` nor `client` — the package installs as a plain dependency and loads nothing',
          file: 'package.json',
        })
      }
      return issues
    },
  },
  {
    id: 'dsh/bundle-patch-exists',
    title: 'Declared patch files exist inside the package',
    severity: 'error',
    description: 'Each `dsh.bundle.patch` entry (a string or a list) must resolve to a file inside the package. Absolute paths and `../` escapes break once the package is installed from the registry.',
    check(ctx) {
      const issues = []
      for (const entry of ctx.patchPaths()) {
        const located = ctx.locate(entry.path)
        if (!located.inside) {
          issues.push({ message: `patch path "${entry.path}" escapes the package directory`, file: 'package.json', hint: 'Use a `./`-relative path inside the package.' })
          continue
        }
        if (!ctx.exists(entry.path)) {
          issues.push({ message: `declared patch file "${entry.path}" does not exist`, file: 'package.json' })
        }
      }
      return issues
    },
  },
  {
    id: 'dsh/bundle-patch-parse',
    title: 'Patch files are readable YAML',
    severity: 'error',
    description: 'The bundle patch is a YAML loader layer. Anything this reader cannot model is reported with its line number instead of being guessed at.',
    check(ctx) {
      const issues = []
      for (const patch of ctx.patches()) {
        if (patch.text === null || patch.error === null) continue
        issues.push({
          message: `cannot read ${patch.path}: ${patch.error.message}`,
          file: patch.path,
          line: patch.error.line ?? undefined,
        })
      }
      return issues
    },
  },
  {
    id: 'dsh/bundle-patch-shape',
    title: 'Patch has the loader-layer shape',
    severity: 'error',
    description: 'A profile patch layer is a top-level list of loader entries. Entries either target an existing id/name or carry an `insert` list of `{ id, name, config }` items.',
    check(ctx) {
      const issues = []
      for (const patch of ctx.patches()) {
        if (patch.documents === null) continue
        if (patch.documents.length > 1) {
          issues.push({ severity: 'warn', message: `${patch.path} contains ${patch.documents.length} YAML documents; the loader reads one`, file: patch.path })
        }
        const document = patch.documents[0]
        const line = ctx.yamlLineOf(document)
        if (!Array.isArray(document)) {
          issues.push({ message: `${patch.path} must be a top-level list of loader entries`, file: patch.path, line: line ?? undefined })
          continue
        }
        document.forEach((entry, index) => {
          const entryLine = ctx.yamlLineOf(entry) ?? undefined
          if (!isRecord(entry)) {
            issues.push({ message: `entry #${index + 1} is not a mapping`, file: patch.path, line: entryLine })
            return
          }
          if (entry.insert !== undefined) {
            if (!Array.isArray(entry.insert)) {
              issues.push({ message: `entry #${index + 1} has an \`insert\` that is not a list`, file: patch.path, line: entryLine })
              return
            }
            entry.insert.forEach((item, itemIndex) => {
              const itemLine = ctx.yamlLineOf(item) ?? undefined
              if (!isRecord(item)) {
                issues.push({ message: `entry #${index + 1} insert #${itemIndex + 1} is not a mapping`, file: patch.path, line: itemLine })
                return
              }
              if (typeof item.name !== 'string' || item.name.trim() === '') {
                issues.push({ message: `entry #${index + 1} insert #${itemIndex + 1} has no \`name\``, file: patch.path, line: itemLine, hint: 'A loader entry needs a module name to import.' })
              }
              if (item.id !== undefined && (typeof item.id !== 'string' || item.id.trim() === '')) {
                issues.push({ message: `entry #${index + 1} insert #${itemIndex + 1} has a non-string \`id\``, file: patch.path, line: itemLine })
              }
            })
            return
          }
          if (typeof entry.id !== 'string' && typeof entry.name !== 'string') {
            issues.push({ message: `entry #${index + 1} targets nothing: it has neither \`id\` nor \`name\``, file: patch.path, line: entryLine })
          }
        })
      }
      return issues
    },
  },
  {
    id: 'dsh/bundle-patch-loads-package',
    title: 'Patch actually loads this package',
    severity: 'error',
    description: 'A bundle patch that never inserts the package\'s own name is a common copy-paste bug: the plugin installs, the profile boots, and nothing of the plugin is loaded.',
    check(ctx) {
      const issues = []
      const packageName = ctx.manifest?.name
      if (typeof packageName !== 'string' || packageName.trim() === '') return issues
      for (const patch of ctx.patches()) {
        const document = patch.documents?.[0]
        if (!Array.isArray(document)) continue
        const inserted = []
        for (const entry of document) {
          if (!isRecord(entry) || !Array.isArray(entry.insert)) continue
          for (const item of entry.insert) {
            if (isRecord(item) && typeof item.name === 'string') inserted.push(item.name)
          }
        }
        if (inserted.length === 0) continue
        if (inserted.includes(packageName)) continue
        issues.push({
          message: `${patch.path} inserts ${inserted.map((name) => `"${name}"`).join(', ')} but never "${packageName}"`,
          file: patch.path,
          hint: 'A bundle patch should insert its own package name so the loader imports this plugin.',
        })
      }
      return issues
    },
  },
  {
    id: 'dsh/bundle-patch-duplicate-id',
    title: 'Patch entry ids are unique',
    severity: 'warn',
    description: 'Loader ids identify entries in the profile tree; duplicates make later layers target the wrong instance.',
    check(ctx) {
      const issues = []
      for (const patch of ctx.patches()) {
        const document = patch.documents?.[0]
        if (!Array.isArray(document)) continue
        const seen = new Map()
        const collect = (node, line) => {
          if (typeof node !== 'string' || node.trim() === '') return
          if (seen.has(node)) {
            issues.push({ message: `duplicate loader id "${node}" in ${patch.path}`, file: patch.path, line: line ?? undefined })
          } else {
            seen.set(node, line)
          }
        }
        for (const entry of document) {
          if (!isRecord(entry)) continue
          collect(entry.id, ctx.yamlLineOf(entry))
          if (Array.isArray(entry.insert)) {
            for (const item of entry.insert) if (isRecord(item)) collect(item.id, ctx.yamlLineOf(item))
          }
        }
      }
      return issues
    },
  },
  {
    id: 'dsh/bundle-order',
    title: 'Bundle ordering declaration is well formed',
    severity: 'warn',
    description: '`dsh.bundle.order.{before,after}` places the layer relative to sibling bundles; both halves are lists of bundle package names.',
    check(ctx) {
      const bundle = bundleSection(ctx)
      if (bundle === null || bundle.order === undefined) return []
      if (!isRecord(bundle.order)) {
        return [{ message: '`dsh.bundle.order` must be an object with `before` / `after` lists', file: 'package.json' }]
      }
      const issues = []
      for (const key of ['before', 'after']) {
        const value = bundle.order[key]
        if (value === undefined) continue
        if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || item.trim() === '')) {
          issues.push({ message: `\`dsh.bundle.order.${key}\` must be a list of bundle package names`, file: 'package.json' })
        }
      }
      return issues
    },
  },
  {
    id: 'dsh/client-entry',
    title: 'Client half resolves to a shipped file',
    severity: 'error',
    description: 'A `dsh.client` declaration makes the host serve `exports["./client"]` into the web UI. A missing export or missing file is a silently blank client half.',
    check(ctx) {
      const client = clientSection(ctx)
      if (client === null || ctx.manifest === null) return []
      const map = subpathExports(ctx.manifest)
      const target = map?.['./client']
      const path = exportTargetPath(target)
      if (path === null) {
        return [{
          message: '`dsh.client` is declared but `exports["./client"]` is missing',
          file: 'package.json',
          hint: 'Add `"exports": { "./client": "./lib/client.js" }` so the host can serve the browser half.',
        }]
      }
      if (path.includes('*')) return []
      if (!ctx.exists(path)) {
        return [{ message: `\`exports["./client"]\` resolves to "${path}", which does not exist`, file: 'package.json' }]
      }
      return []
    },
  },
  {
    id: 'dsh/client-platform',
    title: 'Client platform is declared as web',
    severity: 'warn',
    description: 'DSH renders plugins in the web UI; `dsh.client.platform` documents that. Unknown values make tooling skip the client half.',
    check(ctx) {
      const client = clientSection(ctx)
      if (client === null) return []
      const platform = client.platform
      if (typeof platform !== 'string' || platform.trim() === '') {
        return [{ message: '`dsh.client` declares no `platform`', file: 'package.json', hint: 'Add `"platform": "web"`.' }]
      }
      if (platform !== 'web') {
        return [{ message: `\`dsh.client.platform\` is "${platform}"; the host renders web only`, file: 'package.json' }]
      }
      return []
    },
  },
  {
    id: 'dsh/client-inject',
    title: 'Client injection list is well formed',
    severity: 'warn',
    description: '`dsh.client.inject` lists the services the browser half binds to. Malformed entries surface as a client half that loads but never renders.',
    check(ctx) {
      const client = clientSection(ctx)
      if (client === null || client.inject === undefined) return []
      if (!Array.isArray(client.inject) || client.inject.some((item) => typeof item !== 'string' || item.trim() === '')) {
        return [{ message: '`dsh.client.inject` must be a list of service ids', file: 'package.json' }]
      }
      return []
    },
  },
  {
    id: 'exports/main-exists',
    title: 'Host entry point exists',
    severity: 'error',
    description: 'The host half is imported from `exports["."]` or `main`; if neither resolves to a file on disk the plugin cannot be loaded.',
    check(ctx) {
      if (ctx.manifest === null) return []
      const map = subpathExports(ctx.manifest)
      const dot = exportTargetPath(map?.['.'])
      const main = typeof ctx.manifest.main === 'string' ? ctx.manifest.main : null
      const path = dot ?? main
      if (path === null) {
        const clientOnly = clientSection(ctx) !== null && bundleSection(ctx) === null
        return [{
          severity: clientOnly ? 'info' : 'error',
          message: clientOnly ? 'no host entry (client-only plugin)' : 'no host entry: neither `exports["."]` nor `main` resolves to a file',
          file: 'package.json',
        }]
      }
      if (path.includes('*')) return []
      if (!ctx.exists(path)) {
        return [{ message: `host entry "${path}" does not exist`, file: 'package.json' }]
      }
      return []
    },
  },
  {
    id: 'exports/package-json',
    title: 'package.json is exported',
    severity: 'warn',
    description: 'Tooling reads the installed manifest through `exports`. Without `"./package.json"` every consumer that inspects the plugin has to bypass the export map.',
    check(ctx) {
      if (ctx.manifest === null) return []
      const map = subpathExports(ctx.manifest)
      if (map === null) return []
      if (map['./package.json'] !== undefined) return []
      return [{
        message: '`exports` does not expose `"./package.json"`',
        file: 'package.json',
        hint: 'Add `"./package.json": "./package.json"` to the export map.',
        fix: { id: 'exports-package-json', description: 'add "./package.json" to exports' },
      }]
    },
  },
  {
    id: 'exports/patch-export',
    title: 'Patch file is exported',
    severity: 'info',
    description: 'Publishing the patch path in the export map lets tooling inspect the layer without resolving inside the package.',
    check(ctx) {
      if (ctx.manifest === null) return []
      const map = subpathExports(ctx.manifest)
      if (map === null) return []
      const declared = ctx.patchPaths()
      if (declared.length === 0) return []
      const exported = Object.keys(map).filter((key) => key.endsWith('.yml') || key.endsWith('.yaml'))
      if (exported.length > 0) return []
      return [{
        message: 'the bundle patch file is not exposed in `exports`',
        file: 'package.json',
        hint: `Add \`"./cordis.patch.yml": "./${declared[0].path.replace(/^\.\//, '')}"\` alongside the other entries.`,
      }]
    },
  },
  {
    id: 'exports/targets-exist',
    title: 'Every export target exists',
    severity: 'error',
    description: 'An export map entry that points at a missing file fails at import time, after the package is installed.',
    check(ctx) {
      if (ctx.manifest === null) return []
      const issues = []
      for (const target of ctx.collectExportTargets()) {
        if (target.includes('*')) continue
        const path = target.replace(/^\.\//, '')
        if (ctx.exists(path)) continue
        issues.push({ message: `\`exports\` target "${target}" does not exist`, file: 'package.json' })
      }
      return issues
    },
  },
  {
    id: 'exports/bin-exists',
    title: 'Every bin target exists',
    severity: 'error',
    description: '`bin` entries become executable shims; a missing target creates a broken command for every user of the plugin.',
    check(ctx) {
      if (ctx.manifest === null) return []
      const issues = []
      for (const target of ctx.collectBinTargets()) {
        const path = target.replace(/^\.\//, '')
        if (!ctx.exists(path)) issues.push({ message: `\`bin\` target "${target}" does not exist`, file: 'package.json' })
      }
      return issues
    },
  },
]
