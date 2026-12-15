import { manifestRules } from './manifest.js'
import { dshRules } from './dsh.js'
import { peerRules } from './peers.js'
import { compatRules } from './compat.js'
import { assetRules } from './assets.js'
import { shippingRules } from './shipping.js'

const SEVERITY_RANK = { error: 0, warn: 1, info: 2 }

/** Every rule, in reporting order. `RULES.md` documents them by id. */
export const rules = [
  ...manifestRules,
  ...dshRules,
  ...peerRules,
  ...compatRules,
  ...assetRules,
  ...shippingRules,
]

export const ruleIds = rules.map((rule) => rule.id)

/**
 * A selector is an exact rule id (`manifest/license`) or a family prefix
 * (`manifest/*`). Selectors are what `--ignore` and `--only` accept.
 */
export function matchesSelector(id, selector) {
  if (typeof selector !== 'string') return false
  const trimmed = selector.trim()
  if (trimmed === '' || trimmed === '*') return true
  if (trimmed.endsWith('/*')) return id.startsWith(`${trimmed.slice(0, -1)}`)
  return id === trimmed
}

function normalizeIssue(rule, raw, severityOverrides) {
  const overridden = typeof severityOverrides?.[rule.id] === 'string' ? severityOverrides[rule.id] : null
  const severity = raw.severity ?? overridden ?? rule.severity
  return {
    rule: rule.id,
    severity: SEVERITY_RANK[severity] === undefined ? rule.severity : severity,
    message: String(raw.message ?? ''),
    file: typeof raw.file === 'string' ? raw.file : null,
    line: Number.isInteger(raw.line) ? raw.line : null,
    hint: typeof raw.hint === 'string' ? raw.hint : null,
    fix: raw.fix ?? null,
  }
}

function sortIssues(issues) {
  return issues.sort((left, right) => {
    if (left.severity !== right.severity) return SEVERITY_RANK[left.severity] - SEVERITY_RANK[right.severity]
    const leftFile = left.file ?? ''
    const rightFile = right.file ?? ''
    if (leftFile !== rightFile) return leftFile < rightFile ? -1 : 1
    const leftLine = left.line ?? 0
    const rightLine = right.line ?? 0
    if (leftLine !== rightLine) return leftLine - rightLine
    if (left.rule !== right.rule) return left.rule < right.rule ? -1 : 1
    return left.message < right.message ? -1 : left.message > right.message ? 1 : 0
  })
}

/**
 * Run every applicable rule against a context.
 *
 * A rule that throws is reported as an internal error instead of aborting the
 * run: a diagnostic tool that dies on one odd manifest is worse than one that
 * says which check it could not complete.
 *
 * @param {import('../context.js').Context} ctx
 * @param {{ignore?: string[], only?: string[], severityOverrides?: Record<string, 'error'|'warn'|'info'>}} [options]
 */
export function runRules(ctx, options = {}) {
  const ignore = Array.isArray(options.ignore) ? options.ignore : []
  const only = Array.isArray(options.only) ? options.only : []
  const severityOverrides = options.severityOverrides ?? null
  const selected = rules.filter((rule) => {
    if (only.length > 0 && !only.some((selector) => matchesSelector(rule.id, selector))) return false
    if (ignore.some((selector) => matchesSelector(rule.id, selector))) return false
    return true
  })

  const issues = []
  const executed = []
  for (const rule of selected) {
    executed.push(rule.id)
    let produced
    try {
      produced = rule.check(ctx)
    } catch (error) {
      issues.push({
        rule: rule.id,
        severity: 'error',
        message: `internal error while checking: ${error instanceof Error ? error.message : String(error)}`,
        file: null,
        line: null,
        hint: 'This is a bug in dsh-plugin-doctor, not in the plugin.',
        fix: null,
      })
      continue
    }
    if (!Array.isArray(produced)) continue
    for (const raw of produced) {
      if (raw === null || raw === undefined) continue
      const issue = normalizeIssue(rule, raw, severityOverrides)
      if (ignore.some((selector) => matchesSelector(issue.rule, selector))) continue
      issues.push(issue)
    }
  }

  const deduped = []
  const seen = new Set()
  for (const issue of issues) {
    const key = `${issue.rule}\u0000${issue.file}\u0000${issue.line}\u0000${issue.message}`
    if (seen.has(key)) continue
    seen.add(key)
    deduped.push(issue)
  }

  return { issues: sortIssues(deduped), executed }
}

/** Counts used by every renderer and the exit-code decision. */
export function summarize(issues) {
  let errors = 0
  let warnings = 0
  let infos = 0
  for (const issue of issues) {
    if (issue.severity === 'error') errors += 1
    else if (issue.severity === 'warn') warnings += 1
    else infos += 1
  }
  return { errors, warnings, infos, total: issues.length }
}

export { SEVERITY_RANK }
