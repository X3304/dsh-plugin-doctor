#!/usr/bin/env node
/**
 * Run the whole test suite in one process.
 *
 * The isolation flag that keeps `node --test` from spawning a child per file was
 * renamed between Node lines:
 *
 * - Node 24+: `--test-isolation=none`
 * - Node 22.x: `--experimental-test-isolation=none`
 *
 * Passing the wrong one fails the run before a single test executes, which is
 * exactly how CI caught it on Node 22. This runner picks the right flag for the
 * running version and passes an explicit file list, so it does not depend on
 * shell glob expansion or on the runner's directory discovery either.
 *
 * Usage: node scripts/run-tests.mjs [extra node --test args…]
 */
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const testDir = join(root, 'test')
const files = readdirSync(testDir)
  .filter((name) => name.endsWith('.test.js'))
  .sort()
  .map((name) => join('test', name))

if (files.length === 0) {
  console.error('run-tests: no test/*.test.js files found')
  process.exit(1)
}

const major = Number(process.versions.node.split('.')[0])
const isolationFlag = major >= 24 ? '--test-isolation=none' : '--experimental-test-isolation=none'

const result = spawnSync(
  process.execPath,
  ['--test', isolationFlag, ...process.argv.slice(2), ...files],
  { cwd: root, stdio: 'inherit' },
)

if (result.error !== undefined) {
  console.error(`run-tests: ${result.error.message}`)
  process.exit(1)
}
process.exit(result.status ?? 1)
