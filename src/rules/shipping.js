import { subpathExports, exportTargetPath } from './dsh.js'
import { isRecord } from './shared.js'

const LICENSE_FILE_RE = /^(?:licen[cs]e|copying)(?:\..*)?$/i
const README_FILE_RE = /^readme(?:\..*)?$/i

function dshOf(manifest) {
  return isRecord(manifest?.dsh) ? manifest.dsh : null
}

/** The package-relative artifacts a working plugin must ship, with severity. */
function requiredArtifacts(ctx) {
  const artifacts = []
  const dsh = dshOf(ctx.manifest)
  if (dsh === null) return artifacts

  for (const entry of ctx.patchPaths()) artifacts.push({ path: entry.path.replace(/^\.\//, ''), why: 'bundle patch', severity: 'error' })

  const map = subpathExports(ctx.manifest)
  const hostEntry = exportTargetPath(map?.['.']) ?? (typeof ctx.manifest.main === 'string' ? ctx.manifest.main : null)
  if (hostEntry !== null && !hostEntry.includes('*')) artifacts.push({ path: hostEntry.replace(/^\.\//, ''), why: 'host entry', severity: 'error' })

  if (isRecord(dsh.client)) {
    const clientEntry = exportTargetPath(map?.['./client'])
    if (clientEntry !== null && !clientEntry.includes('*')) artifacts.push({ path: clientEntry.replace(/^\.\//, ''), why: 'client entry', severity: 'error' })
  }

  if (typeof ctx.manifest.icon === 'string') artifacts.push({ path: ctx.manifest.icon.replace(/^\.\//, ''), why: 'icon', severity: 'warn' })

  const seen = new Set()
  return artifacts.filter((artifact) => {
    if (seen.has(artifact.path)) return false
    seen.add(artifact.path)
    return true
  })
}

export const shippingRules = [
  {
    id: 'files/field',
    title: 'A files allowlist is used',
    severity: 'info',
    description: 'Without `files`, npm publishes everything not ignored — dev scripts, fixtures, local config. An allowlist makes the published tarball match what the plugin actually needs.',
    check(ctx) {
      if (ctx.manifest === null) return []
      if (Array.isArray(ctx.manifest.files)) return []
      return [{ message: 'no `files` allowlist; the published tarball is whatever .npmignore does not exclude', file: 'package.json', hint: 'Add `"files": ["lib", "cordis.patch.yml", "README.md", "LICENSE"]`.' }]
    },
  },
  {
    id: 'files/required-artifacts-shipped',
    title: 'Runtime artifacts are in the published tarball',
    severity: 'error',
    description: 'This simulates `npm pack`. A runtime file that the working tree has but `files` excludes is present on the author\'s machine and gone for every user — the most expensive class of bug this tool catches.',
    check(ctx) {
      if (ctx.manifest === null) return []
      const issues = []
      for (const artifact of requiredArtifacts(ctx)) {
        if (ctx.isPacked(artifact.path)) continue
        issues.push({
          severity: artifact.severity,
          message: `${artifact.why} "${artifact.path}" is missing from the published tarball`,
          file: 'package.json',
          hint: Array.isArray(ctx.manifest.files)
            ? `Add it (or its directory) to \`files\`.`
            : 'Add a `files` allowlist that keeps this path.',
          fix: Array.isArray(ctx.manifest.files) && artifact.severity === 'error'
            ? { id: 'files-add-artifact', path: artifact.path, description: `add "${artifact.path}" to files` }
            : undefined,
        })
      }
      return issues
    },
  },
  {
    id: 'files/unmatched-entry',
    title: 'Every files entry matches something',
    severity: 'warn',
    description: 'A `files` entry that matches nothing is usually a renamed directory left behind; it silently drops whatever the author meant to publish.',
    check(ctx) {
      const issues = []
      for (const entry of ctx.pack.missingEntries) {
        issues.push({ message: `\`files\` entry "${entry}" matches no file or directory`, file: 'package.json' })
      }
      for (const entry of ctx.pack.unmatchedGlobs) {
        issues.push({ severity: 'info', message: `\`files\` glob "${entry}" matches nothing`, file: 'package.json' })
      }
      return issues
    },
  },
  {
    id: 'files/readme',
    title: 'README is shipped',
    severity: 'info',
    description: 'The catalog shows the README. A package that ships without one shows a bare card.',
    check(ctx) {
      if (ctx.manifest === null) return []
      for (const file of ctx.files) {
        if (!file.includes('/') && README_FILE_RE.test(file)) {
          return ctx.isPacked(file) ? [] : [{ message: `${file} exists but is not in the published tarball`, file: 'package.json' }]
        }
      }
      return [{ message: 'no README file at the package root', file: 'package.json' }]
    },
  },
  {
    id: 'files/license',
    title: 'License file is shipped',
    severity: 'warn',
    description: 'npm always publishes a LICENSE file that exists at the package root, so this only fires when one exists but the allowlist would drop it.',
    check(ctx) {
      if (ctx.manifest === null) return []
      if (ctx.manifest.license === undefined) return []
      const licenseFile = ctx.files.find((file) => !file.includes('/') && LICENSE_FILE_RE.test(file))
      if (licenseFile === undefined) return []
      return ctx.isPacked(licenseFile) ? [] : [{ message: `${licenseFile} exists but is not in the published tarball`, file: 'package.json' }]
    },
  },
]
