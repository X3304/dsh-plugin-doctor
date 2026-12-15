import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { summarize } from './rules/index.js'

const here = dirname(fileURLToPath(import.meta.url))
const ownManifest = JSON.parse(readFileSync(join(here, '..', 'package.json'), 'utf8'))

export const TOOL = { name: ownManifest.name, version: ownManifest.version }
export const REPORT_SCHEMA_VERSION = 1
export const REPORT_SCHEMA_URL = 'https://raw.githubusercontent.com/X3304/dsh-plugin-doctor/main/schema/report.schema.json'

/** Assemble the serialisable report shared by every renderer and by CI. */
export function buildReport(ctx, issues, meta = {}) {
  const summary = summarize(issues)
  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    tool: TOOL,
    target: {
      directory: ctx.dir,
      name: typeof ctx.manifest?.name === 'string' ? ctx.manifest.name : null,
      version: typeof ctx.manifest?.version === 'string' ? ctx.manifest.version : null,
      hasManifest: ctx.manifest !== null,
      manifestError: ctx.manifestError,
    },
    host: ctx.host,
    pack: {
      mode: ctx.pack.mode,
      fileCount: ctx.pack.files.size,
    },
    durationMs: meta.durationMs ?? null,
    rulesExecuted: meta.rulesExecuted ?? null,
    summary: { ...summary, ok: summary.errors === 0 },
    issues,
  }
}

const ANSI = {
  reset: '\u001B[0m',
  bold: '\u001B[1m',
  dim: '\u001B[2m',
  red: '\u001B[31m',
  yellow: '\u001B[33m',
  blue: '\u001B[34m',
  green: '\u001B[32m',
  gray: '\u001B[90m',
}

const SEVERITY_STYLE = {
  error: { color: ANSI.red, label: 'error' },
  warn: { color: ANSI.yellow, label: 'warn ' },
  info: { color: ANSI.blue, label: 'info ' },
}

function painter(colorEnabled) {
  return (text, ...codes) => (colorEnabled ? `${codes.join('')}${text}${ANSI.reset}` : text)
}

/** Human-readable output: grouped by severity, with a hint per finding. */
export function renderPretty(report, options = {}) {
  const color = options.color !== false
  const paint = painter(color)
  const lines = []
  const target = report.target
  const label = target.name === null ? '(no package.json)' : `${target.name}@${target.version ?? '0.0.0-unknown'}`
  lines.push(`${paint(TOOL.name, ANSI.bold)} ${TOOL.version}`)
  lines.push(`${paint('target', ANSI.dim)} ${label}  ${paint(target.directory, ANSI.gray)}`)
  const hostLabel = report.host.version === null
    ? `unknown${report.host.invalid === undefined ? '' : ` (unparseable: ${report.host.invalid})`}`
    : `DSH ${report.host.version}`
  lines.push(`${paint('host', ANSI.dim)}   ${hostLabel} ${paint(`(${report.host.source})`, ANSI.gray)}`)
  lines.push(`${paint('pack', ANSI.dim)}   ${report.pack.mode === 'files' ? 'files allowlist' : 'no allowlist (whole tree)'}, ${report.pack.fileCount} files`)
  lines.push('')

  if (report.target.manifestError !== null) {
    lines.push(`${paint('fatal', ANSI.red, ANSI.bold)} ${report.target.manifestError}`)
  }

  const maxIssues = Number.isInteger(options.maxIssues) ? options.maxIssues : 200
  const shown = report.issues.slice(0, maxIssues)
  for (const issue of shown) {
    const style = SEVERITY_STYLE[issue.severity] ?? SEVERITY_STYLE.info
    const head = `${paint(style.label, style.color, ANSI.bold)} ${paint(issue.rule, ANSI.dim)}`
    const location = issue.file === null ? '' : ` ${paint(`${issue.file}${issue.line === null ? '' : `:${issue.line}`}`, ANSI.gray)}`
    lines.push(`${head}${location}`)
    lines.push(`      ${issue.message}`)
    if (issue.hint !== null) lines.push(`      ${paint(`hint: ${issue.hint}`, ANSI.gray)}`)
    if (issue.fix !== null && typeof issue.fix === 'object' && typeof issue.fix.description === 'string') {
      lines.push(`      ${paint(`fixable: ${issue.fix.description} (run with --fix)`, ANSI.green)}`)
    }
  }
  if (report.issues.length > shown.length) {
    lines.push('')
    lines.push(paint(`… ${report.issues.length - shown.length} more; raise --max-issues or use --json`, ANSI.gray))
  }
  lines.push('')

  const { errors, warnings, infos } = report.summary
  const parts = []
  if (errors > 0) parts.push(paint(`${errors} error${errors === 1 ? '' : 's'}`, ANSI.red, ANSI.bold))
  if (warnings > 0) parts.push(paint(`${warnings} warning${warnings === 1 ? '' : 's'}`, ANSI.yellow))
  if (infos > 0) parts.push(paint(`${infos} info`, ANSI.blue))
  if (parts.length === 0) parts.push(paint('no findings', ANSI.green, ANSI.bold))
  const timing = report.durationMs === null ? '' : paint(`  (${report.durationMs}ms, ${report.rulesExecuted} rules)`, ANSI.gray)
  const verdict = report.target.manifestError !== null
    ? paint('✖ cannot read package.json', ANSI.red, ANSI.bold)
    : errors === 0
      ? paint('✔ installable', ANSI.green, ANSI.bold)
      : paint('✖ blocking problems found', ANSI.red, ANSI.bold)
  lines.push(`${verdict}  ${parts.join(paint(' · ', ANSI.dim))}${timing}`)
  return lines.join('\n')
}

/** GitHub Actions workflow-command annotations. */
export function renderGithub(report) {
  const escape = (value) => String(value)
    .replace(/%/g, '%25')
    .replace(/\r/g, '%0D')
    .replace(/\n/g, '%0A')
    .replace(/:/g, '%3A')
    .replace(/,/g, '%2C')
  const lines = []
  for (const issue of report.issues) {
    if (issue.severity === 'info') continue
    const command = issue.severity === 'error' ? 'error' : 'warning'
    const properties = []
    if (issue.file !== null) properties.push(`file=${escape(issue.file)}`)
    if (issue.line !== null) properties.push(`line=${issue.line}`)
    properties.push(`title=${escape(`dsh-plugin-doctor: ${issue.rule}`)}`)
    lines.push(`::${command} ${properties.join(',')}::${escape(issue.hint === null ? issue.message : `${issue.message} — ${issue.hint}`)}`)
  }
  if (lines.length === 0) lines.push(`::notice title=dsh-plugin-doctor::no findings (${report.rulesExecuted ?? '?'} rules)`)
  return lines.join('\n')
}

/** Machine-readable output; stable across versions by `schemaVersion`. */
export function renderJson(report) {
  return JSON.stringify({ $schema: REPORT_SCHEMA_URL, ...report }, null, 2)
}
