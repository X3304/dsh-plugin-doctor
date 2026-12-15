import { readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { readTextFile, statFile, toPosixPath, walkFiles } from './fs-utils.js'
import { npmPackFiles, isPacked } from './pack.js'
import { resolveHostVersion } from './host.js'
import { YamlError, lineOf, parseYaml } from './yaml.js'

/** Package-relative paths whose presence matters to the rules. */
const PATCH_CONVENTIONAL_PATH = 'cordis.patch.yml'

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Every package-relative target referenced by an `exports` object. */
export function collectExportTargets(manifest) {
  const targets = []
  const seen = new WeakSet()
  const visit = (value) => {
    if (typeof value === 'string') {
      if (value.startsWith('./')) targets.push(value)
      return
    }
    if (Array.isArray(value)) {
      for (const item of value) visit(item)
      return
    }
    if (isRecord(value)) {
      if (seen.has(value)) return
      seen.add(value)
      for (const item of Object.values(value)) visit(item)
    }
  }
  if (isRecord(manifest.exports)) {
    for (const value of Object.values(manifest.exports)) visit(value)
  } else {
    visit(manifest.exports)
  }
  return targets
}

/** `bin` entries as package-relative paths. */
export function collectBinTargets(manifest) {
  if (typeof manifest.bin === 'string') return [manifest.bin]
  if (!isRecord(manifest.bin)) return []
  return Object.values(manifest.bin).filter((value) => typeof value === 'string')
}

/**
 * Load a plugin directory into the context every rule receives.
 *
 * @param {string} directory
 * @param {{hostVersion?: string, dshHome?: string}} [options]
 */
export function createContext(directory, options = {}) {
  const dir = resolve(directory)
  const files = walkFiles(dir)
  const fileSet = new Set(files)
  const dirSet = new Set()
  for (const path of files) {
    const segments = path.split('/')
    for (let index = 1; index < segments.length; index += 1) dirSet.add(segments.slice(0, index).join('/'))
  }

  const packageJsonPath = join(dir, 'package.json')
  const packageJsonRaw = readTextFile(packageJsonPath)
  const packageJsonBom = typeof packageJsonRaw === 'string' && packageJsonRaw.charCodeAt(0) === 0xfeff
  const packageJsonText = packageJsonBom ? packageJsonRaw.slice(1) : packageJsonRaw
  let manifest = null
  let manifestError = null
  if (packageJsonText === null) {
    manifestError = 'package.json is missing or unreadable'
  } else {
    try {
      manifest = JSON.parse(packageJsonText)
      if (!isRecord(manifest)) {
        manifestError = 'package.json does not contain a JSON object'
        manifest = null
      }
    } catch (error) {
      manifestError = `package.json is not valid JSON: ${error.message}`
    }
  }

  const pack = manifest === null ? { mode: 'all', files: new Set(), missingEntries: [], unmatchedGlobs: [] } : npmPackFiles(dir, manifest, files)
  const host = resolveHostVersion(options)

  const textCache = new Map()
  const read = (path) => {
    if (typeof path !== 'string') return null
    if (!textCache.has(path)) textCache.set(path, readTextFile(join(dir, path)))
    return textCache.get(path)
  }

  /** Normalise a package-relative path the way a manifest author writes it. */
  const normalizePath = (path) => toPosixPath(path).replace(/\\/g, '/').replace(/^\.\//, '')

  const stat = (path) => (typeof path === 'string' ? statFile(join(dir, path)) : null)
  const size = (path) => stat(path)?.size ?? null
  const exists = (path) => typeof path === 'string' && fileSet.has(normalizePath(path))
  const existsDir = (path) => typeof path === 'string' && dirSet.has(normalizePath(path))

  /** Resolve a package-relative path, reporting whether it escapes the package. */
  const locate = (path) => {
    if (typeof path !== 'string' || path.trim() === '') return { absolute: null, inside: false, relativePath: null }
    const cleaned = path.replace(/\\/g, '/').replace(/^\.\//, '')
    const absolute = resolve(dir, cleaned)
    const relativePath = toPosixPath(relative(dir, absolute))
    const inside = relativePath !== '' && !relativePath.startsWith('..') && !relativePath.startsWith('/')
    return { absolute, inside, relativePath }
  }

  const getDsh = () => (manifest !== null && isRecord(manifest.dsh) ? manifest.dsh : null)

  /** Declared patch files (`dsh.bundle.patch` may be a string or a list). */
  const patchPaths = () => {
    const dsh = getDsh()
    const bundle = dsh !== null && isRecord(dsh.bundle) ? dsh.bundle : null
    if (bundle === null) return []
    const declared = bundle.patch
    if (typeof declared === 'string') return [{ declared: true, path: declared }]
    if (Array.isArray(declared)) {
      return declared
        .filter((item) => typeof item === 'string')
        .map((path) => ({ declared: true, path }))
    }
    return []
  }

  const parsePatch = (path) => {
    const text = read(path)
    if (text === null) return { path, text: null, documents: null, error: null }
    try {
      return { path, text, ...parseYaml(text), error: null }
    } catch (error) {
      if (error instanceof YamlError) return { path, text, documents: null, error: { message: error.message, line: error.line } }
      return { path, text, documents: null, error: { message: error.message, line: null } }
    }
  }

  const patches = () => {
    const declared = patchPaths()
    if (declared.length > 0) return declared.map((entry) => parsePatch(entry.path))
    return exists(PATCH_CONVENTIONAL_PATH) ? [parsePatch(PATCH_CONVENTIONAL_PATH)] : []
  }

  return {
    dir,
    files,
    fileSet,
    dirSet,
    packageJsonPath,
    packageJsonText,
    packageJsonBom,
    manifest,
    manifestError,
    pack,
    host,
    options,
    read,
    stat,
    size,
    exists,
    existsDir,
    normalizePath,
    isPacked: (path) => isPacked(pack, typeof path === 'string' ? normalizePath(path) : path),
    locate,
    getDsh,
    patchPaths,
    patches,
    yamlLineOf: lineOf,
    conventionalPatchPath: PATCH_CONVENTIONAL_PATH,
    collectExportTargets: () => (manifest === null ? [] : collectExportTargets(manifest)),
    collectBinTargets: () => (manifest === null ? [] : collectBinTargets(manifest)),
    packageSize: () => {
      let total = 0
      for (const path of files) {
        try {
          total += statSync(join(dir, path)).size
        } catch {
          // raced away mid-walk; not worth failing the run over
        }
      }
      return total
    },
  }
}
