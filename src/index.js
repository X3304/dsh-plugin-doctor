/**
 * Public API. Everything the CLI does is available here, so a market, a
 * registry crawler or a release script can run the same checks in-process.
 *
 * @example
 * import { doctor } from 'dsh-plugin-doctor'
 * const result = doctor('./my-plugin')
 * if (!result.ok) console.error(result.report.issues)
 */

import { createContext } from './context.js'
import { runRules, rules, ruleIds, summarize, matchesSelector } from './rules/index.js'
import { applyFixes } from './fixes.js'
import { buildReport, TOOL, REPORT_SCHEMA_VERSION, renderGithub, renderJson, renderPretty } from './report.js'

export { createContext } from './context.js'
export { runRules, summarize, matchesSelector, ruleIds, rules } from './rules/index.js'
export { applyFixes } from './fixes.js'
export { resolveHostVersion } from './host.js'
export { parseYaml, YamlError } from './yaml.js'
export { parse as parseSemver, compare as compareSemver, satisfies, validRange, parseRange, sort as sortVersions } from './semver.js'
export { npmPackFiles } from './pack.js'
export { buildReport, renderPretty, renderJson, renderGithub, TOOL, REPORT_SCHEMA_VERSION }

/**
 * Check one plugin directory.
 *
 * @param {string} directory plugin package directory
 * @param {{
 *   hostVersion?: string,
 *   dshHome?: string,
 *   env?: Record<string, string | undefined>,
 *   ignore?: string[],
 *   only?: string[],
 *   severityOverrides?: Record<string, 'error'|'warn'|'info'>,
 * }} [options]
 * @returns {{
 *   ok: boolean,
 *   report: ReturnType<typeof buildReport>,
 *   context: ReturnType<typeof createContext>,
 * }}
 */
export function doctor(directory, options = {}) {
  const started = Date.now()
  const context = createContext(directory, options)
  const { issues, executed } = runRules(context, options)
  const report = buildReport(context, issues, {
    durationMs: Date.now() - started,
    rulesExecuted: executed.length,
  })
  return { ok: report.summary.errors === 0, report, context }
}

export const version = TOOL.version
