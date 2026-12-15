import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from '../scripts/build-rules-doc.mjs'
import { rules, ruleIds } from '../src/rules/index.js'

test('RULES.md is generated from the registry and up to date', () => {
  const committed = readFileSync(fileURLToPath(new URL('../RULES.md', import.meta.url)), 'utf8')
  assert.equal(committed, build(), 'run: node scripts/build-rules-doc.mjs')
})

test('rule ids are unique and namespaced', () => {
  assert.equal(new Set(ruleIds).size, ruleIds.length)
  for (const id of ruleIds) assert.match(id, /^[a-z]+\/[a-z0-9-]+$/, id)
})

test('every rule documents itself', () => {
  for (const rule of rules) {
    assert.ok(rule.title.length > 8, rule.id)
    assert.ok(rule.description.length > 40, rule.id)
    assert.ok(['error', 'warn', 'info'].includes(rule.severity), rule.id)
    assert.equal(typeof rule.check, 'function', rule.id)
  }
})

test('the checked-in JSON schemas are valid JSON', () => {
  for (const name of ['report.schema.json', 'dsh-manifest.schema.json']) {
    const text = readFileSync(fileURLToPath(new URL(`../schema/${name}`, import.meta.url)), 'utf8')
    const schema = JSON.parse(text)
    assert.equal(schema.$schema, 'http://json-schema.org/draft-07/schema#')
    assert.equal(typeof schema.$id, 'string')
    assert.equal(typeof schema.properties, 'object')
  }
})

test('the committed report schema matches a real report', () => {
  const schema = JSON.parse(readFileSync(fileURLToPath(new URL('../schema/report.schema.json', import.meta.url)), 'utf8'))
  const report = {
    $schema: 'https://raw.githubusercontent.com/X3304/dsh-plugin-doctor/main/schema/report.schema.json',
    schemaVersion: 1,
    tool: { name: 'dsh-plugin-doctor', version: '0.1.0' },
    target: { directory: '/p', name: 'dsh-x', version: '1.0.0', hasManifest: true, manifestError: null },
    host: { version: '0.2.0-rc.2', source: 'runtime' },
    pack: { mode: 'files', fileCount: 3 },
    durationMs: 4,
    rulesExecuted: 42,
    summary: { errors: 0, warnings: 0, infos: 0, total: 0, ok: true },
    issues: [],
  }
  for (const key of schema.required) assert.ok(key in report, `report is missing required key ${key}`)
  for (const key of Object.keys(report)) assert.ok(key in schema.properties, `schema does not describe ${key}`)
})
