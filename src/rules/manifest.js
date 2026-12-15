import { parse as parseVersion } from '../semver.js'

const NPM_NAME_RE = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/
/** Scripts that run on a registry install and are blocked unless approved. */
const INSTALL_SCRIPT_KEYS = ['preinstall', 'install', 'postinstall']
const LICENSE_FILE_RE = /^(?:licen[cs]e|copying)(?:\..*)?$/i

/** @param {import('../context.js').Context} ctx */
function findLicenseFile(ctx) {
  for (const file of ctx.files) {
    if (!file.includes('/') && LICENSE_FILE_RE.test(file)) return file
  }
  return null
}

export const manifestRules = [
  {
    id: 'manifest/identity',
    title: 'Manifest has a name and a valid semver version',
    severity: 'error',
    description: 'package.json must carry a non-empty `name` and a `version` that parses as semver; the market keys updates and compatibility off both.',
    check(ctx) {
      if (ctx.manifest === null) return []
      const issues = []
      if (typeof ctx.manifest.name !== 'string' || ctx.manifest.name.trim() === '') {
        issues.push({ message: 'package.json has no `name`', file: 'package.json' })
      }
      const version = ctx.manifest.version
      if (typeof version !== 'string' || version.trim() === '') {
        issues.push({ message: 'package.json has no `version`', file: 'package.json', hint: 'Publishing needs an explicit semver version; the market compares it against npm.' })
      } else if (parseVersion(version) === null) {
        issues.push({ message: `version "${version}" is not valid semver`, file: 'package.json', hint: 'Use complete major.minor.patch, e.g. 0.1.0 — ranges and "latest" are not versions.' })
      }
      return issues
    },
  },
  {
    id: 'manifest/private',
    title: 'Manifest is publishable',
    severity: 'error',
    description: 'A `"private": true` manifest is skipped by npm publish, so the plugin can never reach the market.',
    check(ctx) {
      if (ctx.manifest === null || ctx.manifest.private !== true) return []
      return [{ message: 'package.json sets `"private": true`; npm publish will refuse to publish it', file: 'package.json', hint: 'Remove the field, or ship the plugin under a different name. This is usually left over from a workspace template.' }]
    },
  },
  {
    id: 'manifest/name',
    title: 'Package name is a valid npm name',
    severity: 'warn',
    description: 'npm names are lowercase, URL-safe and at most 214 characters. The market resolves plugin ids by package name.',
    check(ctx) {
      if (ctx.manifest === null || typeof ctx.manifest.name !== 'string') return []
      const name = ctx.manifest.name
      const issues = []
      if (name.length > 214) issues.push({ message: `name is ${name.length} characters; npm allows at most 214`, file: 'package.json' })
      if (!NPM_NAME_RE.test(name)) issues.push({ message: `name "${name}" is not a valid npm package name`, file: 'package.json', hint: 'Lowercase letters, digits, `-`, `.`, `_`; scope it as @scope/name if needed.' })
      return issues
    },
  },
  {
    id: 'manifest/license',
    title: 'License is declared and present',
    severity: 'warn',
    description: 'Maintainer programs and corporate users check licenses. A declared license without a LICENSE file, or a LICENSE file without a declaration, is reported.',
    check(ctx) {
      if (ctx.manifest === null) return []
      const issues = []
      const declared = ctx.manifest.license
      const licenseFile = findLicenseFile(ctx)
      if (typeof declared !== 'string' || declared.trim() === '') {
        issues.push({ message: 'package.json declares no `license`', file: 'package.json', hint: licenseFile === null ? 'Add `"license": "MIT"` and a LICENSE file.' : `Add \`"license"\` to match the bundled ${licenseFile}.` })
      } else if (declared.trim().toUpperCase() === 'UNLICENSED') {
        issues.push({ message: '`license` is UNLICENSED, which blocks downstream reuse', file: 'package.json' })
      } else if (licenseFile === null) {
        issues.push({ message: `license "${declared}" is declared but no LICENSE file is bundled`, file: 'package.json', hint: 'Add a LICENSE file (and list it in `files` if you use a whitelist).' })
      }
      return issues
    },
  },
  {
    id: 'manifest/links',
    title: 'Repository, homepage and bugs links are set',
    severity: 'info',
    description: 'The market shows links, update sources and a GitHub Discussion thread per plugin; without a repository it cannot resolve a source repository or changelog.',
    check(ctx) {
      if (ctx.manifest === null) return []
      const issues = []
      const repository = typeof ctx.manifest.repository === 'string'
        ? ctx.manifest.repository
        : ctx.manifest.repository?.url
      if (typeof repository !== 'string' || repository.trim() === '') {
        issues.push({ message: 'no `repository` field; the market cannot resolve the plugin source', file: 'package.json', hint: 'Add `"repository": { "type": "git", "url": "git+https://github.com/<owner>/<repo>.git" }`.' })
      }
      if (typeof ctx.manifest.homepage !== 'string' || ctx.manifest.homepage.trim() === '') {
        issues.push({ message: 'no `homepage` field', file: 'package.json' })
      }
      if (typeof ctx.manifest.bugs !== 'string' && typeof ctx.manifest.bugs?.url !== 'string') {
        issues.push({ message: 'no `bugs` field', file: 'package.json' })
      }
      return issues
    },
  },
  {
    id: 'manifest/install-scripts',
    title: 'No install-time lifecycle scripts',
    severity: 'error',
    description: 'DSH installs plugins non-interactively. `preinstall`/`install`/`postinstall` run on every registry install and are blocked as unapproved scripts, so the install either skips them or fails. `prepare` does not run for registry consumers but does run for git and file installs, where a missing build script fails the install.',
    check(ctx) {
      if (ctx.manifest === null || ctx.manifest.scripts === null || typeof ctx.manifest.scripts !== 'object') return []
      const issues = []
      for (const key of INSTALL_SCRIPT_KEYS) {
        const command = ctx.manifest.scripts[key]
        if (typeof command !== 'string' || command.trim() === '') continue
        issues.push({
          message: `\`scripts.${key}\` runs at install time ("${command}")`,
          file: 'package.json',
          hint: 'Ship the built files and move any build to `prepack`; install-time scripts are blocked by npm 11 unless the user approves them.',
        })
      }
      const prepare = ctx.manifest.scripts.prepare
      if (typeof prepare === 'string' && prepare.trim() !== '') {
        issues.push({
          severity: 'warn',
          message: `\`scripts.prepare\` runs on git and local-file installs ("${prepare}")`,
          file: 'package.json',
          hint: 'It does not run for registry consumers, but it does for git/file sources — where a half-built package appears if npm blocks it. Build in `prepack` and publish the artifacts instead.',
        })
      }
      return issues
    },
  },
  {
    id: 'manifest/keywords',
    title: 'Discovery keywords are present',
    severity: 'info',
    description: 'Catalog search and filtering rely on keywords; `dsh-plugin` plus your feature keywords make the plugin discoverable.',
    check(ctx) {
      if (ctx.manifest === null) return []
      const keywords = Array.isArray(ctx.manifest.keywords) ? ctx.manifest.keywords.filter((item) => typeof item === 'string') : []
      if (keywords.includes('dsh-plugin')) return []
      return [{ message: '`keywords` does not include "dsh-plugin"', file: 'package.json', hint: 'Add `"dsh-plugin"` (and `"deepseek-harness"`) so catalog search can classify the plugin.' }]
    },
  },
  {
    id: 'manifest/bom',
    title: 'package.json has no UTF-8 byte order mark',
    severity: 'info',
    description: 'Editors and shells on Windows sometimes write a BOM. Node\'s JSON loaders strip it, so the host reads the manifest, but scripts that parse package.json directly do not. The doctor strips the BOM before parsing and reports it here.',
    check(ctx) {
      if (ctx.manifest === null || ctx.packageJsonBom !== true) return []
      return [{
        message: 'package.json starts with a UTF-8 BOM (EF BB BF)',
        file: 'package.json',
        hint: 'Save the file as UTF-8 without BOM. Node tolerates it; many scripts that call JSON.parse on the file do not.',
      }]
    },
  },
  {
    id: 'manifest/engines-node',
    title: 'Node engine floor is declared',
    severity: 'info',
    description: 'DSH ships a bundled Node runtime. Declaring `engines.node` documents the floor the plugin was tested against and lets package managers warn early.',
    check(ctx) {
      if (ctx.manifest === null) return []
      const engines = ctx.manifest.engines
      if (engines === null || typeof engines !== 'object') {
        return [{ message: 'no `engines.node` floor declared', file: 'package.json', hint: 'Add `"engines": { "node": ">=22.12.0" }` to match the bundled runtime.' }]
      }
      const node = engines.node
      if (node === undefined) {
        return [{ message: '`engines` exists but declares no `node` floor', file: 'package.json' }]
      }
      return []
    },
  },
]

/** Whether a file at the package root matches the conventional license names. */
export { LICENSE_FILE_RE }
