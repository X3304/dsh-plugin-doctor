import { readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parse as parseVersion } from './semver.js'
import { readTextFile } from './fs-utils.js'

/**
 * Best-effort discovery of the running DSH version.
 *
 * Precedence:
 * 1. `--host-version` (explicit wins, also what CI pins)
 * 2. `DSH_HOST_VERSION` environment variable
 * 3. `$DSH_HOME/dsh-runtimes/<runtime>/runtime.json` → `desktopVersion`
 * 4. `<home>/.dsh/…` fallback when `DSH_HOME` is unset
 *
 * Detected-but-unparseable values are reported as `invalid` rather than passed
 * to range checks, so a broken marker can never silently pass a plugin.
 *
 * @returns {{version: string|null, source: string, invalid?: string}}
 */
export function resolveHostVersion(options = {}) {
  const env = options.env ?? process.env
  const explicit = options.hostVersion ?? null
  if (typeof explicit === 'string' && explicit.trim() !== '') {
    const value = explicit.trim()
    return parseVersion(value) === null
      ? { version: null, source: 'flag', invalid: value }
      : { version: value, source: 'flag' }
  }

  const fromEnv = env.DSH_HOST_VERSION
  if (typeof fromEnv === 'string' && fromEnv.trim() !== '') {
    const value = fromEnv.trim()
    return parseVersion(value) === null
      ? { version: null, source: 'env', invalid: value }
      : { version: value, source: 'env' }
  }

  const home = env.DSH_HOME ?? options.dshHome ?? join(homedir(), '.dsh')
  const candidates = []
  const runtimes = join(home, 'dsh-runtimes')
  try {
    for (const entry of readdirSync(runtimes, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      candidates.push(join(runtimes, entry.name, 'runtime.json'))
    }
  } catch {
    // no runtimes directory: fall through to the marker files below
  }
  candidates.push(join(home, 'runtime.json'))

  for (const marker of candidates) {
    const text = readTextFile(marker)
    if (text === null) continue
    let parsed
    try {
      parsed = JSON.parse(text)
    } catch {
      continue
    }
    const declared = parsed?.desktopVersion ?? parsed?.dshVersion ?? parsed?.version
    if (typeof declared !== 'string' || declared.trim() === '') continue
    const value = declared.trim()
    return parseVersion(value) === null
      ? { version: null, source: 'runtime', invalid: value }
      : { version: value, source: 'runtime' }
  }

  return { version: null, source: 'none' }
}
