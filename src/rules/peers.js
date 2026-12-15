import { isRecord } from './shared.js'
import { validRange } from '../semver.js'

const HOST_PACKAGE_PREFIX = '@deepseek-ai/'

/**
 * A DSH plugin never bundles the host: cordis and the `@deepseek-ai/*` services
 * are supplied by the running harness. A second copy resolved from
 * `dependencies` gives the plugin its own cordis instance, which is the classic
 * "plugin loads but its services are invisible" failure.
 */
export const peerRules = [
  {
    id: 'peers/host-packages-are-peers',
    title: 'Host packages are peer dependencies',
    severity: 'error',
    description: 'Every `@deepseek-ai/*` package must be a `peerDependency`. In `dependencies` npm installs a second copy and the plugin talks to a cordis instance the host does not own.',
    check(ctx) {
      const dependencies = ctx.manifest?.dependencies
      if (!isRecord(dependencies)) return []
      const issues = []
      for (const [name, range] of Object.entries(dependencies)) {
        if (!name.startsWith(HOST_PACKAGE_PREFIX)) continue
        issues.push({
          message: `"${name}": "${range}" is a direct dependency`,
          file: 'package.json',
          hint: 'Move it to `peerDependencies` (the host provides it). `devDependencies` is fine for types and local builds.',
        })
      }
      return issues
    },
  },
  {
    id: 'peers/react',
    title: 'React is a peer for client halves',
    severity: 'warn',
    description: 'The browser half renders with the host\'s React. Declaring `react` (and `react-dom` when used) as peers keeps a single React instance.',
    check(ctx) {
      const dsh = isRecord(ctx.manifest?.dsh) ? ctx.manifest.dsh : null
      if (dsh === null || !isRecord(dsh.client)) return []
      const peers = ctx.manifest.peerDependencies
      if (isRecord(peers) && typeof peers.react === 'string') return []
      const bundled = ctx.manifest.dependencies
      if (isRecord(bundled) && typeof bundled.react === 'string') {
        return [{ message: '`react` is a direct dependency of a client plugin; two React copies break hooks', file: 'package.json', hint: 'Move `react` (and `react-dom`) to `peerDependencies`.' }]
      }
      return [{ message: 'client plugin declares no `react` peer', file: 'package.json', hint: 'Add `"react": "^18.2.0"` to `peerDependencies` alongside `react-dom` when it is used.' }]
    },
  },
  {
    id: 'peers/ranges-parse',
    title: 'Peer ranges are parseable',
    severity: 'warn',
    description: 'The market judges compatibility by intersecting peer ranges. A range it cannot parse leaves the plugin shown as "unknown".',
    check(ctx) {
      const peers = ctx.manifest?.peerDependencies
      if (!isRecord(peers)) return []
      const issues = []
      for (const [name, range] of Object.entries(peers)) {
        if (typeof range !== 'string') {
          issues.push({ message: `peer "${name}" has a non-string range`, file: 'package.json' })
          continue
        }
        if (validRange(range)) continue
        issues.push({ message: `peer "${name}" range "${range}" is not a semver range`, file: 'package.json', hint: 'Git URLs, `file:` and `workspace:` specs cannot be compared against a host version.' })
      }
      return issues
    },
  },
  {
    id: 'peers/optional-meta',
    title: 'Optional peers are declared consistently',
    severity: 'warn',
    description: '`peerDependenciesMeta` may only describe peers that are actually declared; an orphan entry is silently ignored.',
    check(ctx) {
      const peers = isRecord(ctx.manifest?.peerDependencies) ? ctx.manifest.peerDependencies : {}
      const meta = ctx.manifest?.peerDependenciesMeta
      if (!isRecord(meta)) return []
      const issues = []
      for (const [name, entry] of Object.entries(meta)) {
        if (!(name in peers)) {
          issues.push({ message: `\`peerDependenciesMeta\` mentions "${name}", which is not a declared peer`, file: 'package.json' })
        }
        if (entry !== undefined && !isRecord(entry)) {
          issues.push({ message: `\`peerDependenciesMeta.${name}\` must be an object`, file: 'package.json' })
        }
      }
      return issues
    },
  },
]
