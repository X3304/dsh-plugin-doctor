import { isRecord, stringList } from './shared.js'
import { parse as parseVersion, aboveAllUpperBounds, satisfies, validRange } from '../semver.js'

const COMPATIBILITY_VALUES = new Set(['compatible', 'incompatible', 'unknown'])
const HOST_PEER_RE = /^@deepseek-ai\/dsh(?:-|$)/

/** Both places the ecosystem declares the DSH requirement. */
export function declaredHostRanges(manifest) {
  const topLevel = isRecord(manifest?.engines) && typeof manifest.engines.dsh === 'string' ? manifest.engines.dsh.trim() : null
  const dsh = isRecord(manifest?.dsh) && isRecord(manifest.dsh.engines) && typeof manifest.dsh.engines.dsh === 'string'
    ? manifest.dsh.engines.dsh.trim()
    : null
  return { topLevel, nested: dsh }
}

function lockstepPeers(manifest) {
  const peers = manifest?.peerDependencies
  if (!isRecord(peers)) return []
  return Object.entries(peers)
    .filter(([name, range]) => HOST_PEER_RE.test(name) && typeof range === 'string')
    .map(([name, range]) => ({ name, range }))
}

export const compatRules = [
  {
    id: 'engines/dsh-declared',
    title: 'Host requirement is declared',
    severity: 'warn',
    description: 'The market derives its compatibility badge from `engines.dsh` (top level or under `dsh.engines.dsh`) plus lockstep `@deepseek-ai/dsh-*` peers. Without either, the plugin is shown as unknown and hidden by the "compatible only" filter.',
    check(ctx) {
      if (ctx.manifest === null) return []
      const { topLevel, nested } = declaredHostRanges(ctx.manifest)
      const peers = lockstepPeers(ctx.manifest)
      if (topLevel !== null || nested !== null) {
        if (topLevel !== null && nested !== null && topLevel !== nested) {
          return [{
            message: `two different DSH requirements: engines.dsh "${topLevel}" vs dsh.engines.dsh "${nested}"`,
            file: 'package.json',
            hint: 'Declare it in one place. Tooling reads the top-level `engines.dsh` first, so a stale nested copy misleads readers.',
          }]
        }
        return []
      }
      if (peers.length > 0) return []
      return [{
        message: 'no DSH requirement declared (`engines.dsh` or any `@deepseek-ai/dsh-*` peer)',
        file: 'package.json',
        hint: 'Add `"engines": { "dsh": ">=0.2.0-rc.1 <0.3.0-0" }` matching the release line you tested against.',
      }]
    },
  },
  {
    id: 'engines/dsh-parse',
    title: 'Host requirement is a semver range',
    severity: 'warn',
    description: 'A range the host gate cannot evaluate is treated as unverified, so a real mismatch is discovered by the user as a refused install.',
    check(ctx) {
      if (ctx.manifest === null) return []
      const { topLevel, nested } = declaredHostRanges(ctx.manifest)
      const issues = []
      for (const [where, range] of [['engines.dsh', topLevel], ['dsh.engines.dsh', nested]]) {
        if (range === null || validRange(range)) continue
        issues.push({ message: `${where} "${range}" is not a semver range`, file: 'package.json' })
      }
      return issues
    },
  },
  {
    id: 'engines/host-mismatch',
    title: 'Declared host requirement matches the running host',
    severity: 'error',
    description: 'Compares the declaration against the detected host version with prereleases included, mirroring the market\'s discovery check. Only an explicit upper/exact bound violation is an error; a newer host past an implicit caret ceiling is a warning, because the ecosystem is full of deliberately sloppy ranges.',
    check(ctx) {
      if (ctx.manifest === null || ctx.host.version === null) return []
      const { topLevel, nested } = declaredHostRanges(ctx.manifest)
      const declaration = topLevel ?? nested
      if (declaration === null) return []
      const host = ctx.host.version
      const result = satisfies(host, declaration, { includePrerelease: true })
      if (result === null || result === true) return []
      const explicitBound = /[<]/.test(declaration)
      const crosses = aboveAllUpperBounds(host, declaration)
      const direction = crosses === true
        ? `host ${host} is newer than the range's upper bound`
        : `host ${host} does not satisfy "${declaration}"`
      return [{
        severity: explicitBound ? 'error' : 'warn',
        message: `${direction} (declared: "${declaration}")`,
        file: 'package.json',
        hint: `Confirm against the current release line and widen the range, e.g. ">=${host} <0.3.0-0", before publishing.`,
      }]
    },
  },
  {
    id: 'compat/releases-shape',
    title: 'Per-release compatibility notes are well formed',
    severity: 'warn',
    description: '`dsh.compatibility.dshReleases` maps exact DSH versions to compatible / incompatible / unknown. It is how a plugin states test-by-test evidence rather than a range guess.',
    check(ctx) {
      const dsh = isRecord(ctx.manifest?.dsh) ? ctx.manifest.dsh : null
      const compatibility = dsh !== null && isRecord(dsh.compatibility) ? dsh.compatibility : null
      if (compatibility === null || compatibility.dshReleases === undefined) return []
      const releases = compatibility.dshReleases
      if (!isRecord(releases)) {
        return [{ message: '`dsh.compatibility.dshReleases` must map versions to verdicts', file: 'package.json' }]
      }
      const issues = []
      for (const [version, verdict] of Object.entries(releases)) {
        if (parseVersion(version) === null) {
          issues.push({ message: `dshReleases key "${version}" is not a version`, file: 'package.json' })
        }
        if (typeof verdict !== 'string' || !COMPATIBILITY_VALUES.has(verdict)) {
          issues.push({ message: `dshReleases["${version}"] is "${String(verdict)}"; expected compatible, incompatible or unknown`, file: 'package.json' })
        }
      }
      return issues
    },
  },
  {
    id: 'compat/host-verdict',
    title: 'Host verdict is not contradicted by the note table',
    severity: 'error',
    description: 'If the note table covers the running host and calls it incompatible, installing this plugin on that host is known-bad; a table that does not mention the host is reported so the note stays current.',
    check(ctx) {
      if (ctx.manifest === null) return []
      const dsh = isRecord(ctx.manifest.dsh) ? ctx.manifest.dsh : null
      const compatibility = dsh !== null && isRecord(dsh.compatibility) ? dsh.compatibility : null
      const releases = compatibility !== null && isRecord(compatibility.dshReleases) ? compatibility.dshReleases : null
      if (releases === null) return []
      const entries = Object.keys(releases)
      if (entries.length === 0) return []
      if (ctx.host.version === null) return []
      const verdict = releases[ctx.host.version]
      if (verdict === 'incompatible') {
        return [{ message: `the note table marks DSH ${ctx.host.version} as incompatible`, file: 'package.json', hint: 'Either fix the plugin for this host or stop advertising it; the market surfaces this table.' }]
      }
      if (verdict === undefined) {
        const covered = entries.length
        return [{ severity: 'warn', message: `the note table covers ${covered} DSH version(s) but not the running ${ctx.host.version}`, file: 'package.json', hint: 'Add the release you just tested against, with `"compatible"` or `"unknown"`.' }]
      }
      return []
    },
  },
]

export { COMPATIBILITY_VALUES, stringList }
