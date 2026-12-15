import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

/** A host version the fixture manifests are written against. */
export const HOST = '0.2.0-rc.2'

/**
 * Materialise a throwaway plugin directory.
 *
 * @param {Record<string, string | object>} files package-relative path → contents
 * @returns {{dir: string, cleanup: () => void}}
 */
export function makePlugin(files) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-doctor-'))
  for (const [path, content] of Object.entries(files)) {
    const absolute = join(dir, path)
    mkdirSync(dirname(absolute), { recursive: true })
    writeFileSync(absolute, typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`, 'utf8')
  }
  return {
    dir,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  }
}

/** A manifest that passes every rule; spread `overrides` or `dsh`/`peerDependencies` to break one thing. */
export function manifest(overrides = {}) {
  const base = {
    name: 'dsh-test-plugin',
    version: '1.0.0',
    description: 'test fixture',
    keywords: ['dsh-plugin', 'deepseek-harness'],
    license: 'MIT',
    type: 'module',
    main: 'lib/index.js',
    repository: { type: 'git', url: 'git+https://github.com/X3304/dsh-plugin-doctor.git' },
    homepage: 'https://github.com/X3304/dsh-plugin-doctor#readme',
    bugs: { url: 'https://github.com/X3304/dsh-plugin-doctor/issues' },
    exports: {
      '.': './lib/index.js',
      './cordis.patch.yml': './cordis.patch.yml',
      './package.json': './package.json',
    },
    files: ['lib', 'cordis.patch.yml', 'README.md', 'LICENSE'],
    engines: { node: '>=22.12.0', dsh: '>=0.2.0-rc.1 <0.3.0-0' },
    dsh: {
      bundle: { patch: './cordis.patch.yml' },
    },
    peerDependencies: {
      '@deepseek-ai/cordis': '^4.0.2',
    },
  }
  return { ...base, ...overrides }
}

/** The files a minimal clean plugin needs, before any deliberate breakage. */
export function cleanPlugin(overrides = {}) {
  return {
    'package.json': overrides.packageJson ?? manifest(),
    'cordis.patch.yml': patchYaml('dsh-test-plugin'),
    'lib/index.js': 'export const name = "dsh-test-plugin"\nexport function apply() {}\n',
    'README.md': '# dsh-test-plugin\n',
    'LICENSE': 'MIT\n',
    ...(overrides.files ?? {}),
  }
}

/** A bundle patch inserting one plugin by name. */
export function patchYaml(name, id = 'test-plugin') {
  return `- insert:\n    - id: ${id}\n      name: ${name}\n      config: {}\n`
}

/** Rule ids a report contains. */
export function ruleIdsOf(report) {
  return report.issues.map((issue) => issue.rule)
}

/** Issues for one rule. */
export function issuesOf(report, ruleId) {
  return report.issues.filter((issue) => issue.rule === ruleId)
}
