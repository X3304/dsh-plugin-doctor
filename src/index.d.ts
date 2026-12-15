/**
 * Types for the dsh-plugin-doctor public API.
 *
 * The runtime is plain ESM JavaScript; this file is hand-maintained and
 * exercised by `node --test` through the same import graph.
 */

export type Severity = 'error' | 'warn' | 'info'

export interface IssueFix {
  id: string
  description: string
  path?: string
}

export interface Issue {
  rule: string
  severity: Severity
  message: string
  file: string | null
  line: number | null
  hint: string | null
  fix: IssueFix | null
}

export interface RawIssue {
  severity?: Severity
  message: string
  file?: string
  line?: number
  hint?: string
  fix?: IssueFix
}

export interface Rule {
  id: string
  title: string
  severity: Severity
  description: string
  check: (context: Context) => RawIssue[]
}

export interface HostVersion {
  version: string | null
  source: 'flag' | 'env' | 'runtime' | 'none'
  invalid?: string
}

export interface ParsedPatch {
  path: string
  text: string | null
  documents: unknown[] | null
  error: { message: string; line: number | null } | null
}

export interface Context {
  dir: string
  files: string[]
  fileSet: Set<string>
  dirSet: Set<string>
  packageJsonPath: string
  packageJsonText: string | null
  /** True when package.json starts with a UTF-8 BOM (stripped before parsing). */
  packageJsonBom: boolean
  manifest: Record<string, any> | null
  manifestError: string | null
  pack: {
    mode: 'files' | 'all'
    files: Set<string>
    missingEntries: string[]
    unmatchedGlobs: string[]
  }
  host: HostVersion
  read: (path: string) => string | null
  stat: (path: string) => import('node:fs').Stats | null
  size: (path: string) => number | null
  exists: (path: string) => boolean
  existsDir: (path: string) => boolean
  normalizePath: (path: string) => string
  isPacked: (path: string) => boolean
  locate: (path: string) => { absolute: string | null; inside: boolean; relativePath: string | null }
  getDsh: () => Record<string, any> | null
  patchPaths: () => { declared: boolean; path: string }[]
  patches: () => ParsedPatch[]
  yamlLineOf: (node: unknown) => number | null
  conventionalPatchPath: string
  collectExportTargets: () => string[]
  collectBinTargets: () => string[]
  packageSize: () => number
}

export interface Report {
  schemaVersion: 1
  tool: { name: string; version: string }
  target: {
    directory: string
    name: string | null
    version: string | null
    hasManifest: boolean
    manifestError: string | null
  }
  host: HostVersion
  pack: { mode: 'files' | 'all'; fileCount: number }
  durationMs: number | null
  rulesExecuted: number | null
  summary: { errors: number; warnings: number; infos: number; total: number; ok: boolean }
  issues: Issue[]
}

export interface DoctorOptions {
  /** Host version to check against; skips detection when set. */
  hostVersion?: string
  /** Overrides the DSH home used for detection (defaults to `$DSH_HOME`). */
  dshHome?: string
  /** Environment used for detection; defaults to `process.env`. */
  env?: Record<string, string | undefined>
  /** Rule selectors to skip: exact ids or `family/*`. */
  ignore?: string[]
  /** Rule selectors to run exclusively. */
  only?: string[]
  /** Force a rule's severity without touching its implementation. */
  severityOverrides?: Record<string, Severity>
}

export interface DoctorResult {
  ok: boolean
  report: Report
  context: Context
}

export declare const rules: Rule[]
export declare const ruleIds: string[]
export declare const TOOL: { name: string; version: string }
export declare const REPORT_SCHEMA_VERSION: 1
export declare const version: string

export declare function doctor(directory: string, options?: DoctorOptions): DoctorResult
export declare function createContext(directory: string, options?: DoctorOptions): Context
export declare function runRules(context: Context, options?: DoctorOptions): { issues: Issue[]; executed: string[] }
export declare function summarize(issues: Issue[]): { errors: number; warnings: number; infos: number; total: number }
export declare function matchesSelector(id: string, selector: string): boolean
export declare function applyFixes(context: Context, issues: Issue[]): {
  applied: { issue: Issue; description: string }[]
  failed: { issue: Issue; reason: string }[]
}
export declare function resolveHostVersion(options?: DoctorOptions): HostVersion
export declare function buildReport(
  context: Context,
  issues: Issue[],
  meta?: { durationMs?: number; rulesExecuted?: number },
): Report
export declare function renderPretty(report: Report, options?: { color?: boolean; maxIssues?: number }): string
export declare function renderJson(report: Report): string
export declare function renderGithub(report: Report): string

export declare function parseYaml(text: string): { documents: unknown[] }
export declare class YamlError extends Error {
  line: number | null
}
export declare function parseSemver(version: string): {
  major: number
  minor: number
  patch: number
  prerelease: (number | string)[]
  build: string | null
  raw: string
} | null
export declare function compareSemver(a: string, b: string): -1 | 0 | 1
export declare function satisfies(version: string, range: string, options?: { includePrerelease?: boolean }): boolean | null
export declare function validRange(range: string): boolean
export declare function parseRange(range: string): ({ op: string; version: unknown }[] | null)[] | null
export declare function sortVersions(versions: string[]): string[]
export declare function npmPackFiles(
  directory: string,
  manifest: Record<string, any>,
  allFiles: string[],
): { mode: 'files' | 'all'; files: Set<string>; missingEntries: string[]; unmatchedGlobs: string[] }
