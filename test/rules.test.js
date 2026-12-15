import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { doctor } from '../src/index.js'
import { HOST, cleanPlugin, issuesOf, makePlugin, manifest, ruleIdsOf } from './helpers.js'

function check(files, options = {}) {
  const plugin = makePlugin(files)
  try {
    const result = doctor(plugin.dir, { hostVersion: HOST, ...options })
    return result.report
  } finally {
    plugin.cleanup()
  }
}

test('a clean plugin has no errors', () => {
  const report = check(cleanPlugin())
  assert.equal(report.summary.errors, 0, JSON.stringify(report.issues, null, 2))
  assert.equal(report.target.hasManifest, true)
  assert.equal(report.host.version, HOST)
})

test('the committed reference plugin is clean under --strict', () => {
  const fixture = fileURLToPath(new URL('./fixtures/good-plugin/', import.meta.url))
  const { report } = doctor(fixture, { hostVersion: HOST })
  assert.equal(report.summary.errors, 0, JSON.stringify(report.issues, null, 2))
  assert.equal(report.summary.warnings, 0, JSON.stringify(report.issues, null, 2))
})

test('missing package.json is fatal', () => {
  const report = check({ 'README.md': '# x\n' })
  assert.equal(report.target.hasManifest, false)
  assert.match(report.target.manifestError, /missing/)
})

test('invalid JSON is reported, not thrown', () => {
  const report = check({ 'package.json': '{ "name": ' })
  assert.equal(report.target.hasManifest, false)
  assert.match(report.target.manifestError, /not valid JSON/)
})

test('host packages in dependencies are an error', () => {
  const base = manifest()
  const report = check(cleanPlugin({
    packageJson: {
      ...base,
      dependencies: { '@deepseek-ai/cordis': '^4.0.2' },
    },
  }))
  assert.ok(ruleIdsOf(report).includes('peers/host-packages-are-peers'))
})

test('install-time lifecycle scripts are an error, prepare is a warning', () => {
  const withInstall = check(cleanPlugin({
    packageJson: manifest({ scripts: { postinstall: 'node postinstall.mjs' } }),
  }))
  const installIssues = issuesOf(withInstall, 'manifest/install-scripts')
  assert.equal(installIssues.length, 1)
  assert.equal(installIssues[0].severity, 'error')
  assert.match(installIssues[0].message, /postinstall/)

  const withPrepare = check(cleanPlugin({
    packageJson: manifest({ scripts: { prepare: 'npm run build', build: 'node build.mjs' } }),
  }))
  const prepareIssues = issuesOf(withPrepare, 'manifest/install-scripts')
  assert.equal(prepareIssues.length, 1)
  assert.equal(prepareIssues[0].severity, 'warn')
  assert.match(prepareIssues[0].message, /git and local-file installs/)
})

test('a private manifest is an error', () => {
  const report = check(cleanPlugin({ packageJson: manifest({ private: true }) }))
  assert.ok(ruleIdsOf(report).includes('manifest/private'))
})

test('a missing dsh section is an error', () => {
  const base = manifest()
  delete base.dsh
  const report = check(cleanPlugin({ packageJson: base }))
  assert.ok(ruleIdsOf(report).includes('dsh/section'))
  assert.equal(issuesOf(report, 'dsh/section')[0].severity, 'error')
})

test('a missing patch file is an error', () => {
  const files = cleanPlugin()
  delete files['cordis.patch.yml']
  const report = check(files)
  assert.ok(ruleIdsOf(report).includes('dsh/bundle-patch-exists'))
  assert.equal(issuesOf(report, 'dsh/bundle-patch-exists')[0].severity, 'error')
})

test('a patch that never inserts the package is an error', () => {
  const files = cleanPlugin()
  files['cordis.patch.yml'] = '- insert:\n    - id: other\n      name: someone-elses-plugin\n'
  const report = check(files)
  const issues = issuesOf(report, 'dsh/bundle-patch-loads-package')
  assert.equal(issues.length, 1)
  assert.match(issues[0].message, /never "dsh-test-plugin"/)
})

test('tab indentation in the patch is reported with a line', () => {
  const files = cleanPlugin()
  files['cordis.patch.yml'] = '- insert:\n\t- id: x\n'
  const report = check(files)
  const issues = issuesOf(report, 'dsh/bundle-patch-parse')
  assert.equal(issues.length, 1)
  assert.equal(issues[0].line, 2)
})

test('a patch that is not a list is an error', () => {
  const files = cleanPlugin()
  files['cordis.patch.yml'] = 'insert:\n  - id: x\n'
  const report = check(files)
  assert.ok(ruleIdsOf(report).includes('dsh/bundle-patch-shape'))
})

test('client half without an export is an error', () => {
  const base = manifest()
  base.exports = { '.': './lib/index.js', './package.json': './package.json' }
  base.dsh = { bundle: { patch: './cordis.patch.yml' }, client: { platform: 'web' } }
  const report = check(cleanPlugin({ packageJson: base }))
  const issues = issuesOf(report, 'dsh/client-entry')
  assert.equal(issues.length, 1)
  assert.equal(issues[0].severity, 'error')
})

test('files whitelist that drops the patch is caught before publish', () => {
  const base = manifest()
  base.files = ['lib', 'README.md', 'LICENSE']
  const report = check(cleanPlugin({ packageJson: base }))
  const issues = issuesOf(report, 'files/required-artifacts-shipped')
  assert.equal(issues.length, 1)
  assert.match(issues[0].message, /cordis\.patch\.yml/)
  assert.equal(issues[0].fix.id, 'files-add-artifact')
})

test('files whitelist that drops the client bundle is a shipping error', () => {
  const base = manifest()
  base.exports['./client'] = './lib/client.js'
  base.dsh = { bundle: { patch: './cordis.patch.yml' }, client: { platform: 'web' } }
  base.files = ['lib/index.js', 'cordis.patch.yml', 'README.md', 'LICENSE']
  const files = cleanPlugin({ packageJson: base, files: { 'lib/client.js': 'export function apply() {}\n' } })
  const report = check(files)
  const issues = issuesOf(report, 'files/required-artifacts-shipped')
  assert.equal(issues.length, 1)
  assert.match(issues[0].message, /client entry/)
})

test('a UTF-8 BOM in package.json is tolerated and reported as info', () => {
  const files = cleanPlugin()
  files['package.json'] = `\uFEFF${JSON.stringify(manifest(), null, 2)}\n`
  const report = check(files)
  assert.equal(report.target.hasManifest, true)
  assert.equal(report.target.manifestError, null)
  const issues = issuesOf(report, 'manifest/bom')
  assert.equal(issues.length, 1)
  assert.equal(issues[0].severity, 'info')
})

test('host mismatch against the running version is reported', () => {
  const base = manifest({ engines: { node: '>=22.12.0', dsh: '>=0.2.1-rc.5 <0.3.0' } })
  const report = check(cleanPlugin({ packageJson: base }))
  const issues = issuesOf(report, 'engines/host-mismatch')
  assert.equal(issues.length, 1)
  assert.match(issues[0].message, /0\.2\.0-rc\.2/)
})

test('an explicit incompatible verdict for the running host is an error', () => {
  const base = manifest()
  base.dsh = { ...base.dsh, compatibility: { dshReleases: { [HOST]: 'incompatible' } } }
  const report = check(cleanPlugin({ packageJson: base }))
  const issues = issuesOf(report, 'compat/host-verdict')
  assert.equal(issues.length, 1)
  assert.equal(issues[0].severity, 'error')
})

test('a missing DSH requirement is a warning the market cares about', () => {
  const base = manifest()
  delete base.engines.dsh
  const report = check(cleanPlugin({ packageJson: base }))
  const issues = issuesOf(report, 'engines/dsh-declared')
  assert.equal(issues.length, 1)
  assert.equal(issues[0].severity, 'warn')
})

test('unparseable peer ranges are warnings', () => {
  const base = manifest()
  base.peerDependencies = { '@deepseek-ai/cordis': 'workspace:*' }
  const report = check(cleanPlugin({ packageJson: base }))
  assert.equal(issuesOf(report, 'peers/ranges-parse').length, 1)
})

test('an icon that escapes the package is reported', () => {
  const base = manifest({ icon: '../../outside.png' })
  const report = check(cleanPlugin({ packageJson: base }))
  assert.equal(issuesOf(report, 'icon/path').length, 1)
})

test('an oversized icon is reported', () => {
  const base = manifest({ icon: 'assets/icon.png' })
  base.files = [...base.files, 'assets/icon.png']
  const report = check(cleanPlugin({ packageJson: base, files: { 'assets/icon.png': 'x'.repeat(300 * 1024) } }))
  const issues = issuesOf(report, 'icon/size')
  assert.equal(issues.length, 1)
  assert.match(issues[0].message, /256 KiB/)
})

test('ignored rules disappear from the report', () => {
  const base = manifest()
  delete base.engines.dsh
  const withRule = check(cleanPlugin({ packageJson: base }))
  assert.ok(ruleIdsOf(withRule).includes('engines/dsh-declared'))
  const withoutRule = check(cleanPlugin({ packageJson: base }), { ignore: ['engines/*'] })
  assert.equal(ruleIdsOf(withoutRule).includes('engines/dsh-declared'), false)
})

test('severity overrides are applied', () => {
  const base = manifest()
  delete base.engines.dsh
  const report = check(cleanPlugin({ packageJson: base }), { severityOverrides: { 'engines/dsh-declared': 'error' } })
  assert.equal(issuesOf(report, 'engines/dsh-declared')[0].severity, 'error')
})
