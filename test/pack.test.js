import assert from 'node:assert/strict'
import { test } from 'node:test'
import { npmPackFiles, isPacked } from '../src/pack.js'
import { manifest } from './helpers.js'

const TREE = [
  'package.json',
  'README.md',
  'LICENSE',
  'cordis.patch.yml',
  'lib/index.js',
  'lib/client.js',
  'assets/icon.svg',
  'assets/preview.gif',
  'scripts/build.mjs',
]

test('files allowlist keeps only listed paths plus always-included files', () => {
  const packed = npmPackFiles('.', manifest({ files: ['lib'] }), TREE)
  assert.equal(packed.mode, 'files')
  assert.ok(isPacked(packed, 'lib/index.js'))
  assert.ok(isPacked(packed, 'lib/client.js'))
  assert.ok(isPacked(packed, 'package.json'), 'package.json is always packed')
  assert.ok(isPacked(packed, 'README.md'), 'README is always packed')
  assert.ok(isPacked(packed, 'LICENSE'), 'LICENSE is always packed')
  assert.equal(isPacked(packed, 'assets/icon.svg'), false)
  assert.equal(isPacked(packed, 'scripts/build.mjs'), false)
})

test('a trailing slash or a real directory includes the whole subtree', () => {
  const packed = npmPackFiles('.', manifest({ files: ['lib/', 'assets'] }), TREE)
  assert.ok(isPacked(packed, 'lib/index.js'))
  assert.ok(isPacked(packed, 'assets/icon.svg'))
  assert.ok(isPacked(packed, 'assets/preview.gif'))
})

test('globs match across directories', () => {
  const packed = npmPackFiles('.', manifest({ files: ['assets/*.svg', 'lib/**/*.js'] }), TREE)
  assert.ok(isPacked(packed, 'assets/icon.svg'))
  assert.equal(isPacked(packed, 'assets/preview.gif'), false)
  assert.ok(isPacked(packed, 'lib/index.js'))
})

test('entries that match nothing are reported, not ignored', () => {
  const packed = npmPackFiles('.', manifest({ files: ['lib', 'gone', 'nothing/*.png'] }), TREE)
  assert.deepEqual(packed.missingEntries, ['gone'])
  assert.deepEqual(packed.unmatchedGlobs, ['nothing/*.png'])
})

test('main and bin targets are always packed', () => {
  const manifestWithBin = manifest({ files: ['README.md'], main: 'lib/index.js', bin: { tool: 'lib/client.js' } })
  const packed = npmPackFiles('.', manifestWithBin, TREE)
  assert.ok(isPacked(packed, 'lib/index.js'))
  assert.ok(isPacked(packed, 'lib/client.js'))
  assert.equal(isPacked(packed, 'cordis.patch.yml'), false)
})

test('without a files field the whole tree is packed', () => {
  const packed = npmPackFiles('.', manifest({ files: undefined }), TREE)
  assert.equal(packed.mode, 'all')
  assert.ok(isPacked(packed, 'scripts/build.mjs'))
})
