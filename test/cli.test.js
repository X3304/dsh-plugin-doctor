import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { run } from '../src/cli.js'
import { HOST, cleanPlugin, makePlugin, manifest } from './helpers.js'

const FIXTURE = fileURLToPath(new URL('./fixtures/good-plugin/', import.meta.url))

/** Drive the CLI in-process and capture both streams. */
function capture(args, options = {}) {
  const stdout = []
  const stderr = []
  const code = run(args, {
    stdout: (text) => stdout.push(text),
    stderr: (text) => stderr.push(text),
    isTTY: false,
    cwd: options.cwd ?? process.cwd(),
    env: { ...process.env, NO_COLOR: '1', DSH_HOST_VERSION: HOST, ...options.env },
  })
  return { code, stdout: stdout.join(''), stderr: stderr.join('') }
}

function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

test('clean fixture exits 0 with --strict', () => {
  const result = capture([FIXTURE, '--strict'])
  assert.equal(result.code, 0, `${result.stdout}\n${result.stderr}`)
  assert.match(result.stdout, /installable/)
})

test('--json emits a machine-readable report with a stable schema marker', () => {
  const result = capture([FIXTURE, '--json'])
  assert.equal(result.code, 0, result.stderr)
  const report = JSON.parse(result.stdout)
  assert.equal(report.schemaVersion, 1)
  assert.match(report.$schema, /report\.schema\.json$/)
  assert.equal(report.tool.name, 'dsh-plugin-doctor')
  assert.equal(report.summary.ok, true)
  assert.equal(report.target.name, 'dsh-doctor-example')
  assert.equal(report.host.version, HOST)
  assert.equal(report.host.source, 'env')
  assert.ok(Array.isArray(report.issues))
  assert.ok(report.pack.fileCount > 0)
})

test('errors exit 1 and are printed with rule ids', () => {
  const plugin = makePlugin(cleanPlugin({ packageJson: manifest({ private: true }) }))
  try {
    const result = capture([plugin.dir])
    assert.equal(result.code, 1, result.stdout)
    assert.match(result.stdout, /manifest\/private/)
    assert.match(result.stdout, /blocking problems found/)
  } finally {
    plugin.cleanup()
  }
})

test('warnings only exit 0 unless --strict is set', () => {
  const base = manifest()
  delete base.engines.dsh
  const plugin = makePlugin(cleanPlugin({ packageJson: base }))
  try {
    assert.equal(capture([plugin.dir]).code, 0)
    assert.equal(capture([plugin.dir, '--strict']).code, 1)
  } finally {
    plugin.cleanup()
  }
})

test('a directory without package.json exits 2', () => {
  const plugin = makePlugin({ 'README.md': '# nothing\n' })
  try {
    assert.equal(capture([plugin.dir]).code, 2)
  } finally {
    plugin.cleanup()
  }
})

test('--fix rewrites package.json and re-runs the check', () => {
  const base = manifest()
  const plugin = makePlugin(cleanPlugin({ packageJson: base }))
  try {
    const broken = JSON.parse(readFileSync(join(plugin.dir, 'package.json'), 'utf8'))
    delete broken.exports['./package.json']
    writeJson(join(plugin.dir, 'package.json'), broken)

    const dry = capture([plugin.dir, '--json'])
    const dryReport = JSON.parse(dry.stdout)
    assert.ok(dryReport.issues.some((issue) => issue.fix?.id === 'exports-package-json'), JSON.stringify(dryReport.issues))

    const fixed = capture([plugin.dir, '--fix', '--json'])
    assert.equal(fixed.code, 0, fixed.stderr)
    assert.match(fixed.stderr, /applied 1 fix/)
    const after = JSON.parse(readFileSync(join(plugin.dir, 'package.json'), 'utf8'))
    assert.equal(after.exports['./package.json'], './package.json')
  } finally {
    plugin.cleanup()
  }
})

test('--fix adds a missing runtime artifact to files', () => {
  const base = manifest()
  base.files = ['lib', 'README.md', 'LICENSE']
  const plugin = makePlugin(cleanPlugin({ packageJson: base }))
  try {
    const result = capture([plugin.dir, '--fix', '--json'])
    const report = JSON.parse(result.stdout)
    assert.equal(report.summary.errors, 0, JSON.stringify(report.issues))
    const after = JSON.parse(readFileSync(join(plugin.dir, 'package.json'), 'utf8'))
    assert.ok(after.files.includes('cordis.patch.yml'))
  } finally {
    plugin.cleanup()
  }
})

test('a fatal manifest error prints a fatal verdict, not "installable"', () => {
  const plugin = makePlugin({ 'package.json': '{ "name": ', 'README.md': '# x\n' })
  try {
    const result = capture([plugin.dir])
    assert.equal(result.code, 2)
    assert.match(result.stdout, /cannot read package\.json/)
    assert.doesNotMatch(result.stdout, /installable/)
  } finally {
    plugin.cleanup()
  }
})

test('--list-rules lists every rule id', () => {
  const result = capture(['--list-rules'])
  assert.equal(result.code, 0)
  assert.match(result.stdout, /dsh-plugin-doctor \d+\.\d+\.\d+ — \d+ rules/)
  assert.match(result.stdout, /dsh\/bundle-patch-loads-package/)
})

test('--format github emits workflow annotations', () => {
  const plugin = makePlugin(cleanPlugin({ packageJson: manifest({ private: true }) }))
  try {
    const result = capture([plugin.dir, '--format', 'github', '--quiet'])
    assert.equal(result.code, 1)
    assert.match(result.stdout, /::error file=package\.json/)
  } finally {
    plugin.cleanup()
  }
})

test('unknown options are a usage error', () => {
  const result = capture(['--nope'])
  assert.equal(result.code, 2)
  assert.match(result.stderr, /unknown option/)
})

test('--host-version overrides detection', () => {
  const result = capture([FIXTURE, '--json', '--host-version', '0.3.0'])
  const report = JSON.parse(result.stdout)
  assert.equal(report.host.version, '0.3.0')
  assert.equal(report.host.source, 'flag')
  assert.ok(report.issues.some((issue) => issue.rule === 'engines/host-mismatch'))
})

test('package.json dshPluginDoctor config is honoured', () => {
  const base = manifest()
  delete base.engines.dsh
  base.dshPluginDoctor = { ignore: ['engines/*'] }
  const plugin = makePlugin(cleanPlugin({ packageJson: base }))
  try {
    const result = capture([plugin.dir, '--strict', '--json'])
    const report = JSON.parse(result.stdout)
    assert.equal(report.issues.some((issue) => issue.rule === 'engines/dsh-declared'), false)
  } finally {
    plugin.cleanup()
  }
})
