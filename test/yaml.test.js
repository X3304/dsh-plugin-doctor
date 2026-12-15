import assert from 'node:assert/strict'
import { test } from 'node:test'
import { YamlError, lineOf, parseYaml } from '../src/yaml.js'

test('reads a bundle patch', () => {
  const { documents } = parseYaml(`# dsh bundle patch
- insert:
    - id: memory
      name: dsh-memory
      config: {}
`)
  assert.equal(documents.length, 1)
  const entries = documents[0]
  assert.ok(Array.isArray(entries))
  assert.equal(entries[0].insert[0].id, 'memory')
  assert.equal(entries[0].insert[0].name, 'dsh-memory')
  assert.deepEqual(entries[0].insert[0].config, {})
  assert.equal(lineOf(entries[0]), 2)
  assert.equal(lineOf(entries[0].insert[0]), 3)
})

test('reads scalars, comments and quoted hashes', () => {
  const { documents } = parseYaml(`- id: plain
  name: "quoted # not a comment"
  enabled: true
  retries: 3
  ratio: 0.5
  missing: null
  note: 'it''s fine' # trailing comment
`)
  const [entry] = documents[0]
  assert.equal(entry.name, 'quoted # not a comment')
  assert.equal(entry.enabled, true)
  assert.equal(entry.retries, 3)
  assert.equal(entry.ratio, 0.5)
  assert.equal(entry.missing, null)
  assert.equal(entry.note, "it's fine")
})

test('reads flow sequences and mappings', () => {
  const { documents } = parseYaml(`- insert:
    - name: p
      config: { region: china, auto: true }
      list: [a, b, "c d"]
`)
  const item = documents[0][0].insert[0]
  assert.deepEqual(item.config, { region: 'china', auto: true })
  assert.deepEqual(item.list, ['a', 'b', 'c d'])
})

test('reads profile-style patch entries with disable overrides', () => {
  const { documents } = parseYaml(`- id: agent-default-model
  name: "@deepseek-ai/dsh-agent-default-model"
  config:
    provider: deepseek-account
- id: dsh-pet
  disabled: true
`)
  assert.equal(documents[0].length, 2)
  assert.equal(documents[0][0].name, '@deepseek-ai/dsh-agent-default-model')
  assert.equal(documents[0][1].disabled, true)
})

test('counts documents separated by ---', () => {
  const { documents } = parseYaml(`- a: 1
---
- b: 2
`)
  assert.equal(documents.length, 2)
  assert.equal(documents[1][0].b, 2)
})

test('keeps !!js expressions as text', () => {
  const { documents } = parseYaml('- config:\n    home: !!js process.env.DSH_HOME\n')
  assert.equal(documents[0][0].config.home, 'process.env.DSH_HOME')
})

test('rejects tabs in indentation with the line number', () => {
  assert.throws(
    () => parseYaml('- insert:\n\t- id: x\n'),
    (error) => error instanceof YamlError && error.line === 2 && /tab/.test(error.message),
  )
})

test('rejects YAML features it does not model instead of guessing', () => {
  assert.throws(() => parseYaml('- &anchor\n  name: x\n'), YamlError)
  assert.throws(() => parseYaml('- <<: *base\n'), YamlError)
  assert.throws(() => parseYaml('- body: |\n    text\n'), YamlError)
  assert.throws(() => parseYaml(''), YamlError)
})

test('a scalar list item parses as a scalar', () => {
  const { documents } = parseYaml('- insert:\n    - just-a-scalar\n')
  assert.deepEqual(documents[0][0].insert, ['just-a-scalar'])
})
