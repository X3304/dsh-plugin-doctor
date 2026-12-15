#!/usr/bin/env node
import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createContext } from './context.js'
import { runRules, rules, summarize } from './rules/index.js'
import { applyFixes } from './fixes.js'
import { TOOL, buildReport, renderGithub, renderJson, renderPretty } from './report.js'

const USAGE = `${TOOL.name} ${TOOL.version}

Offline conformance checks for DeepSeek Harness plugins: the dsh manifest,
the cordis bundle patch, host and peer contracts, the plugin icon, and the exact
file set npm will publish.

Usage
  dsh-plugin-doctor [directory] [options]

Options
  --json                    machine-readable report (JSON on stdout)
  --format <pretty|json|github>
                            output format; --json is shorthand for --format json
  --github                  GitHub Actions annotations (same as --format github)
  --fix                     apply the safe rewrites the report marks as fixable
  --strict                  exit non-zero on warnings as well as errors
  --host-version <version>  DSH version to check against (default: auto-detect)
  --ignore <selectors>      skip rules: ids or families, comma separated, repeatable
  --only <selectors>        run only these rules
  --max-issues <n>          stop printing after n findings (default 200)
  --list-rules              print every rule id with its default severity
  --no-color                disable ANSI colour
  --quiet                   print only the summary line
  -h, --help                show this help
  -v, --version             print the version

Exit codes
  0  no blocking findings (warnings and info are advisory)
  1  at least one error, or a warning when --strict is set
  2  usage problem, or the target is not a readable package directory

Configuration
  package.json may carry a "dshPluginDoctor" object:
    { "ignore": ["manifest/links"], "severity": { "engines/host-mismatch": "warn" } }
`

const SEVERITIES = new Set(['error', 'warn', 'info'])

function defaultIo() {
  return {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
    isTTY: process.stdout.isTTY === true,
    env: process.env,
    cwd: process.cwd(),
  }
}

function splitSelectors(value) {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '')
}

function parseArgs(argv) {
  const options = {
    directory: null,
    format: null,
    json: false,
    github: false,
    fix: false,
    strict: false,
    hostVersion: null,
    ignore: [],
    only: [],
    color: true,
    quiet: false,
    listRules: false,
    help: false,
    version: false,
    maxIssues: 200,
  }
  const errors = []
  const takeValue = (flag, inline, index) => {
    if (inline !== undefined) return { value: inline, index }
    const next = argv[index + 1]
    if (next === undefined || next.startsWith('-')) {
      errors.push(`${flag} needs a value`)
      return { value: null, index }
    }
    return { value: next, index: index + 1 }
  }

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--') {
      const rest = argv.slice(index + 1)
      if (rest.length > 0 && options.directory === null) options.directory = rest[0]
      break
    }
    const [flag, inline] = argument.startsWith('--') && argument.includes('=')
      ? [argument.slice(0, argument.indexOf('=')), argument.slice(argument.indexOf('=') + 1)]
      : [argument, undefined]

    switch (flag) {
      case '-h':
      case '--help':
        options.help = true
        break
      case '-v':
      case '--version':
        options.version = true
        break
      case '--json':
        options.json = true
        break
      case '--github':
        options.github = true
        break
      case '--fix':
        options.fix = true
        break
      case '--strict':
        options.strict = true
        break
      case '--no-color':
        options.color = false
        break
      case '--quiet':
        options.quiet = true
        break
      case '--list-rules':
        options.listRules = true
        break
      case '--format': {
        const taken = takeValue(flag, inline, index)
        index = taken.index
        if (taken.value !== null) {
          if (!['pretty', 'json', 'github'].includes(taken.value)) errors.push(`unknown format "${taken.value}"`)
          else options.format = taken.value
        }
        break
      }
      case '--host-version': {
        const taken = takeValue(flag, inline, index)
        index = taken.index
        options.hostVersion = taken.value
        break
      }
      case '--ignore': {
        const taken = takeValue(flag, inline, index)
        index = taken.index
        if (taken.value !== null) options.ignore.push(...splitSelectors(taken.value))
        break
      }
      case '--only': {
        const taken = takeValue(flag, inline, index)
        index = taken.index
        if (taken.value !== null) options.only.push(...splitSelectors(taken.value))
        break
      }
      case '--max-issues': {
        const taken = takeValue(flag, inline, index)
        index = taken.index
        if (taken.value !== null) {
          const parsed = Number(taken.value)
          if (!Number.isInteger(parsed) || parsed < 1) errors.push('--max-issues needs a positive integer')
          else options.maxIssues = parsed
        }
        break
      }
      default:
        if (flag.startsWith('-')) errors.push(`unknown option "${flag}"`)
        else if (options.directory === null) options.directory = argument
        else errors.push(`unexpected argument "${argument}"`)
    }
  }

  if (options.json) options.format = 'json'
  if (options.github) options.format = 'github'
  if (options.format === null) options.format = 'pretty'
  return { options, errors }
}

function normaliseConfig(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { ignore: [], severity: null }
  const ignore = Array.isArray(raw.ignore) ? raw.ignore.filter((item) => typeof item === 'string') : []
  const severity = raw.severity !== null && typeof raw.severity === 'object' && !Array.isArray(raw.severity)
    ? Object.fromEntries(Object.entries(raw.severity).filter(([, value]) => typeof value === 'string' && SEVERITIES.has(value)))
    : null
  return { ignore, severity }
}

function rulesTable() {
  const width = Math.max(...rules.map((rule) => rule.id.length))
  const lines = [`${TOOL.name} ${TOOL.version} — ${rules.length} rules`, '']
  for (const rule of rules) {
    lines.push(`${rule.id.padEnd(width)}  ${rule.severity.padEnd(5)}  ${rule.title}`)
  }
  return `${lines.join('\n')}`
}

/**
 * Run the CLI in-process.
 *
 * Kept separate from the shebang entry so tests (and other tools) can drive it
 * without spawning a child process, and so the exit code is a return value
 * rather than a process-global side effect.
 *
 * @param {string[]} argv arguments after the binary name
 * @param {{stdout: (text: string) => void, stderr: (text: string) => void, isTTY?: boolean, env?: NodeJS.ProcessEnv, cwd?: string}} [io]
 * @returns {number} exit code
 */
export function run(argv, io = defaultIo()) {
  const out = typeof io.stdout === 'function' ? io.stdout : defaultIo().stdout
  const err = typeof io.stderr === 'function' ? io.stderr : defaultIo().stderr
  const env = io.env ?? process.env
  const cwd = io.cwd ?? process.cwd()
  const parsed = parseArgs(argv)
  const { options, errors } = parsed

  if (options.help) {
    out(`${USAGE}\n`)
    return 0
  }
  if (options.version) {
    out(`${TOOL.version}\n`)
    return 0
  }
  if (errors.length > 0) {
    for (const error of errors) err(`${TOOL.name}: ${error}\n`)
    err(`run "${TOOL.name} --help" for usage\n`)
    return 2
  }
  if (options.listRules) {
    out(`${rulesTable()}\n`)
    return 0
  }

  const directory = resolve(cwd, options.directory ?? '.')
  if (!existsSync(directory) || !statSync(directory).isDirectory()) {
    err(`${TOOL.name}: "${directory}" is not a directory\n`)
    return 2
  }

  const color = options.color && io.isTTY === true && env.NO_COLOR === undefined && env.TERM !== 'dumb'
  const started = Date.now()
  const contextOptions = options.hostVersion === null ? { env } : { env, hostVersion: options.hostVersion }
  let context = createContext(directory, contextOptions)
  const config = normaliseConfig(context.manifest?.dshPluginDoctor)
  const ignore = [...options.ignore, ...config.ignore]
  const ruleOptions = () => ({ ignore, only: options.only, severityOverrides: config.severity ?? undefined })

  let runResult = runRules(context, ruleOptions())
  let applied = []
  if (options.fix) {
    const fixResult = applyFixes(context, runResult.issues)
    applied = fixResult.applied
    if (applied.length > 0) {
      context = createContext(directory, contextOptions)
      runResult = runRules(context, ruleOptions())
    }
  }

  const report = buildReport(context, runResult.issues, {
    durationMs: Date.now() - started,
    rulesExecuted: runResult.executed.length,
  })

  const fixLines = applied.length === 0
    ? []
    : [`applied ${applied.length} fix${applied.length === 1 ? '' : 'es'}:`, ...applied.map((entry) => `  - ${entry.issue.fix.description}`)]

  if (options.format === 'json') {
    for (const line of fixLines) err(`${line}\n`)
    out(`${renderJson(report)}\n`)
  } else if (options.format === 'github') {
    out(`${renderGithub(report)}\n`)
    if (!options.quiet) out(`${renderPretty(report, { color, maxIssues: options.maxIssues })}\n`)
  } else if (options.quiet) {
    const { errors: errorCount, warnings } = summarize(runResult.issues)
    for (const line of fixLines) out(`${line}\n`)
    out(`${report.target.name ?? '(no package.json)'}: ${errorCount} error, ${warnings} warning, ${report.summary.infos} info\n`)
  } else {
    for (const line of fixLines) out(`${line}\n`)
    out(`${renderPretty(report, { color, maxIssues: options.maxIssues })}\n`)
  }

  if (!report.target.hasManifest) return 2
  if (report.summary.errors > 0) return 1
  if (options.strict && report.summary.warnings > 0) return 1
  return 0
}

function invokedDirectly() {
  const entry = process.argv[1]
  if (typeof entry !== 'string' || entry === '') return false
  try {
    return pathToFileURL(resolve(entry)).href === import.meta.url
  } catch {
    return false
  }
}

if (invokedDirectly()) process.exitCode = run(process.argv.slice(2))
