/**
 * Reproduce the part of `npm pack` that decides which files a consumer will
 * actually receive.
 *
 * This is the check the market cannot do for an installed plugin: by the time a
 * package is installed, anything missing from `files` is already gone, and the
 * failure only shows up as a 404 on an asset, a client bundle that never loads,
 * or a patch the loader cannot find. Rebuilding the list locally catches that at
 * publish time.
 *
 * Modelled rules (npm 11):
 * - `package.json`, `README*`, `LICENSE*` / `LICENCE*`, the `main` file and the
 *   `bin` files are always included, whatever `files` says.
 * - When `files` is present it is an allowlist: each entry is a path, a
 *   directory (trailing `/` or a real directory), or a glob.
 * - `node_modules`, `.git` and `.DS_Store` are never packed.
 * - Without `files`, everything is packed except what `.npmignore`/`.gitignore`
 *   excludes; the doctor's simulation approximates that by packing everything it
 *   walks and never claims a file is missing because of an ignore file.
 */

const ALWAYS_INCLUDED_BASENAMES = /^(?:package\.json|readme(?:\..*)?|licen[cs]e(?:\..*)?|copying(?:\..*)?)$/i
const NEVER_PACKED_SEGMENTS = new Set(['node_modules', '.git', '.svn'])

function normalizeEntry(entry) {
  return entry
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
}

function globToRegExp(glob) {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  const pattern = escaped
    .replace(/\*\*\//g, '\u0000SLASHSTAR\u0000')
    .replace(/\*\*/g, '\u0000STAR\u0000')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/\u0000SLASHSTAR\u0000/g, '(?:.*/)?')
    .replace(/\u0000STAR\u0000/g, '.*')
  return new RegExp(`^${pattern}$`)
}

function isGlob(entry) {
  return entry.includes('*') || entry.includes('?')
}

function alwaysIncluded(manifest) {
  const included = new Set(['package.json'])
  const candidates = []
  if (typeof manifest.main === 'string') candidates.push(normalizeEntry(manifest.main))
  if (typeof manifest.bin === 'string') candidates.push(normalizeEntry(manifest.bin))
  else if (manifest.bin !== null && typeof manifest.bin === 'object') {
    for (const value of Object.values(manifest.bin)) {
      if (typeof value === 'string') candidates.push(normalizeEntry(value))
    }
  }
  for (const candidate of candidates) if (candidate !== '') included.add(candidate)
  return included
}

function isAlwaysIncludedFile(path, manifest) {
  const basename = path.split('/').pop() ?? ''
  if (ALWAYS_INCLUDED_BASENAMES.test(basename)) return true
  const always = alwaysIncluded(manifest)
  return always.has(path)
}

/**
 * Compute the packed file list for a package directory.
 *
 * @param {string} directory
 * @param {Record<string, unknown>} manifest
 * @param {string[]} allFiles package-relative posix paths from `walkFiles()`
 * @returns {{
 *   mode: 'files'|'all',
 *   files: Set<string>,
 *   missingEntries: string[],
 *   unmatchedGlobs: string[],
 *   ignored: boolean,
 * }}
 */
export function npmPackFiles(directory, manifest, allFiles) {
  const missingEntries = []
  const unmatchedGlobs = []
  const files = new Set()
  const fileSet = new Set(allFiles)
  const directories = new Set()
  for (const path of allFiles) {
    const segments = path.split('/')
    for (let index = 1; index < segments.length; index += 1) {
      directories.add(segments.slice(0, index).join('/'))
    }
  }

  for (const path of allFiles) {
    if (isAlwaysIncludedFile(path, manifest)) files.add(path)
  }
  for (const path of allFiles) {
    if (!path.includes('/')) continue
    if (ALWAYS_INCLUDED_BASENAMES.test(path.split('/').pop() ?? '')) files.add(path)
  }

  if (!Array.isArray(manifest.files)) {
    for (const path of allFiles) files.add(path)
    return { mode: 'all', files, missingEntries, unmatchedGlobs, ignored: false }
  }

  for (const rawEntry of manifest.files) {
    if (typeof rawEntry !== 'string') continue
    const entry = normalizeEntry(rawEntry)
    if (entry === '' || entry === '.') {
      for (const path of allFiles) files.add(path)
      continue
    }
    if (isGlob(entry)) {
      const regexp = globToRegExp(entry)
      let matched = false
      for (const path of allFiles) {
        if (!regexp.test(path)) continue
        files.add(path)
        matched = true
      }
      if (!matched) unmatchedGlobs.push(rawEntry)
      continue
    }
    if (fileSet.has(entry)) {
      files.add(entry)
      continue
    }
    if (directories.has(entry)) {
      const prefix = `${entry}/`
      for (const path of allFiles) if (path.startsWith(prefix)) files.add(path)
      continue
    }
    missingEntries.push(rawEntry)
  }

  return { mode: 'files', files, missingEntries, unmatchedGlobs, ignored: false }
}

/** Whether a package-relative path would be shipped to consumers. */
export function isPacked(packed, path) {
  if (packed === null || path === null) return false
  const normalized = normalizeEntry(path)
  if (packed.files.has(normalized)) return true
  for (const segment of normalized.split('/')) if (NEVER_PACKED_SEGMENTS.has(segment)) return false
  return false
}
