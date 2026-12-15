import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

/** Convert an absolute or platform path into a package-relative posix path. */
export function toPosixPath(path) {
  return path.split(sep).join('/')
}

/**
 * Walk a directory and return every file below it as a package-relative posix
 * path. Symlinks are followed once per real path so a self-referencing link
 * cannot hang the walk, and `skip` prunes whole subtrees (`node_modules`, `.git`).
 */
export function walkFiles(root, options = {}) {
  const skip = new Set(options.skip ?? ['node_modules', '.git'])
  const maxFiles = options.maxFiles ?? 20000
  const files = []
  const seen = new Set()

  const visit = (directory) => {
    if (files.length >= maxFiles) return
    let entries
    try {
      entries = readdirSync(directory, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (skip.has(entry.name)) continue
      const absolute = join(directory, entry.name)
      let stats
      try {
        stats = statSync(absolute, { throwIfNoEntry: false })
      } catch {
        continue
      }
      if (stats === undefined) continue
      if (stats.isDirectory()) {
        const key = `${stats.dev}:${stats.ino}`
        if (seen.has(key)) continue
        seen.add(key)
        visit(absolute)
        continue
      }
      if (!stats.isFile()) continue
      files.push(toPosixPath(relative(root, absolute)))
      if (files.length >= maxFiles) return
    }
  }

  visit(root)
  return files.sort()
}

/** Read a text file, returning `null` instead of throwing. */
export function readTextFile(path) {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return null
  }
}

/** `stat` that returns `null` instead of throwing. */
export function statFile(path) {
  try {
    return statSync(path, { throwIfNoEntry: false }) ?? null
  } catch {
    return null
  }
}

/** Format a byte count for humans. */
export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`
}
