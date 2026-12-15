import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  aboveAllUpperBounds,
  compare,
  maxSatisfying,
  parse,
  parseRange,
  satisfies,
  sort,
  validRange,
} from '../src/semver.js'

test('parse accepts full versions and rejects partials', () => {
  assert.equal(parse('1.2.3')?.patch, 3)
  assert.equal(parse('v0.2.0-rc.2')?.prerelease[0], 'rc')
  assert.equal(parse('1.2.3+build.5')?.build, 'build.5')
  assert.equal(parse('1.2'), null)
  assert.equal(parse('latest'), null)
  assert.equal(parse(undefined), null)
})

test('compare orders prereleases before releases', () => {
  const ordered = ['0.2.0-rc.1', '0.2.0-rc.2', '0.2.0-rc.10', '0.2.0', '0.2.1-rc.1', '0.2.1']
  for (let index = 1; index < ordered.length; index += 1) {
    assert.equal(compare(ordered[index - 1], ordered[index]), -1, `${ordered[index - 1]} < ${ordered[index]}`)
  }
  assert.equal(compare('1.0.0', '1.0.0'), 0)
  assert.deepEqual(sort(['1.0.0', '0.2.0-rc.2', '0.2.0']), ['0.2.0-rc.2', '0.2.0', '1.0.0'])
})

test('satisfies caret, tilde and bounded ranges', () => {
  assert.equal(satisfies('4.0.4', '^4.0.4'), true)
  assert.equal(satisfies('5.0.0', '^4.0.4'), false)
  assert.equal(satisfies('0.2.4', '^0.2.0'), true)
  assert.equal(satisfies('0.3.0', '^0.2.0'), false)
  assert.equal(satisfies('1.2.9', '~1.2.1'), true)
  assert.equal(satisfies('1.3.0', '~1.2.1'), false)
  assert.equal(satisfies('2.0.0', '>=1.0.0 <2.0.0-0'), false)
  assert.equal(satisfies('1.9.9', '>=1.0.0 <2.0.0-0'), true)
  assert.equal(satisfies('1.2.3', '1.2.3 - 2.3.4'), true)
  assert.equal(satisfies('2.3.5', '1.2.3 - 2.3.4'), false)
  assert.equal(satisfies('1.5.0', '1'), true)
  assert.equal(satisfies('2.0.0', '1'), false)
  assert.equal(satisfies('1.5.0', '1.2.x'), false)
})

test('satisfies alternatives', () => {
  const range = '>=0.2.0-rc.2 <0.2.1-0 || >=0.2.1-rc.1 <0.3.0-0'
  assert.equal(satisfies('0.2.0-rc.2', range, { includePrerelease: true }), true)
  assert.equal(satisfies('0.2.1-rc.1', range, { includePrerelease: true }), true)
  assert.equal(satisfies('0.2.0-rc.1', range, { includePrerelease: true }), false)
})

test('prerelease gating matches node-semver', () => {
  assert.equal(satisfies('0.2.1-rc.1', '^0.2.0-rc.1'), false)
  assert.equal(satisfies('0.2.1-rc.1', '^0.2.0-rc.1', { includePrerelease: true }), true)
  assert.equal(satisfies('0.2.0-rc.2', '^0.2.0-rc.1'), true)
  assert.equal(satisfies('0.3.0-rc.1', '^0.2.0-rc.1', { includePrerelease: true }), false)
})

test('unparseable ranges return null instead of a verdict', () => {
  for (const range of ['latest', 'file:../x', 'workspace:*', 'git+https://x/y.git', '']) {
    assert.equal(satisfies('1.0.0', range), null, range)
    assert.equal(validRange(range), false, range)
  }
  assert.equal(validRange('*'), true)
  assert.deepEqual(parseRange('*'), [[]])
})

test('maxSatisfying picks the newest match', () => {
  assert.equal(maxSatisfying(['0.1.0', '0.2.0', '0.2.1-rc.1'], '>=0.2.0 <0.3.0-0'), '0.2.0')
  assert.equal(maxSatisfying(['0.1.0'], '^0.2.0'), null)
})

test('aboveAllUpperBounds detects a host past the declared line', () => {
  assert.equal(aboveAllUpperBounds('0.3.0', '^0.1.7'), true)
  assert.equal(aboveAllUpperBounds('0.1.9', '^0.1.7'), false)
  assert.equal(aboveAllUpperBounds('0.2.0-rc.2', '>=0.1.7-rc.1 <0.3.0-0'), false)
})
