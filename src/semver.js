/**
 * A deliberately small semver implementation.
 *
 * The doctor ships with zero runtime dependencies, so it needs its own range
 * evaluation. This covers the comparator shapes that actually occur in DSH
 * plugin manifests (`^`, `~`, `>=`, `<`, `||`, hyphen ranges, `*`, partial
 * `1` / `1.2` versions and prerelease tags such as `0.2.0-rc.2`), not the whole
 * of node-semver. Anything it cannot parse is reported as unparseable rather
 * than guessed at, because a wrong "satisfied" verdict is worse than "unknown".
 *
 * Prerelease gating follows node-semver: a prerelease version only satisfies a
 * range when the alternative it matched also mentions a prerelease on the same
 * major.minor.patch tuple — unless `includePrerelease` is set. Host compatibility
 * checks pass `includePrerelease: true`, mirroring the market's discovery check.
 */

const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/
const PARTIAL_RE = /^v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/
const HYPHEN_RE = /^(\S+)\s+-\s+(\S+)$/

/**
 * @typedef {{ major: number, minor: number, patch: number, prerelease: (number|string)[], build: string|null, raw: string }} Version
 * @typedef {{ op: '>='|'>'|'<'|'<='|'=', version: Version }} Comparator
 * @typedef {Comparator[]} Alternative
 */

/** @returns {Version | null} */
export function parse(version) {
  if (typeof version !== 'string') return null
  const match = SEMVER_RE.exec(version.trim())
  if (match === null) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] === undefined ? [] : match[4].split('.').map((id) => (/^\d+$/.test(id) ? Number(id) : id)),
    build: match[5] ?? null,
    raw: version.trim(),
  }
}

/** @returns {string} */
export function format(version) {
  const base = `${version.major}.${version.minor}.${version.patch}`
  const pre = version.prerelease.length === 0 ? '' : `-${version.prerelease.join('.')}`
  const build = version.build === null ? '' : `+${version.build}`
  return `${base}${pre}${build}`
}

/** @returns {boolean} */
export function valid(version) {
  return parse(version) !== null
}

function compareIdentifier(a, b) {
  const aNumeric = typeof a === 'number'
  const bNumeric = typeof b === 'number'
  if (aNumeric && bNumeric) return a < b ? -1 : a > b ? 1 : 0
  if (aNumeric) return -1
  if (bNumeric) return 1
  return a < b ? -1 : a > b ? 1 : 0
}

/** @returns {-1|0|1} */
export function compare(left, right) {
  const a = typeof left === 'string' ? parse(left) : left
  const b = typeof right === 'string' ? parse(right) : right
  if (a === null || b === null) throw new TypeError('compare() needs two valid versions')
  if (a.major !== b.major) return a.major < b.major ? -1 : 1
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1
  const aPre = a.prerelease
  const bPre = b.prerelease
  if (aPre.length === 0 && bPre.length === 0) return 0
  if (aPre.length === 0) return 1
  if (bPre.length === 0) return -1
  for (let index = 0; index < Math.max(aPre.length, bPre.length); index += 1) {
    const ai = aPre[index]
    const bi = bPre[index]
    if (ai === undefined) return -1
    if (bi === undefined) return 1
    const result = compareIdentifier(ai, bi)
    if (result !== 0) return result
  }
  return 0
}

const X = 'x'
const isX = (value) => value === undefined || value === X || value === '*' || value === 'x' || value === 'X'

/** A partial version, as written in a range: `1`, `1.2`, `1.2.3`, `1.2.x`. */
function parsePartial(raw) {
  const match = PARTIAL_RE.exec(raw.trim())
  if (match === null) return null
  const major = isX(match[1]) ? X : Number(match[1])
  const minor = isX(match[2]) ? X : Number(match[2])
  const patch = isX(match[3]) ? X : Number(match[3])
  if (major === X) return { major: X, minor: X, patch: X, prerelease: [] }
  if (minor === X) return { major, minor: X, patch: X, prerelease: [] }
  if (patch === X) return { major, minor, patch: X, prerelease: [] }
  const prerelease = match[4] === undefined ? [] : match[4].split('.').map((id) => (/^\d+$/.test(id) ? Number(id) : id))
  return { major, minor, patch, prerelease }
}

function version(major, minor, patch, prerelease = []) {
  return { major, minor, patch, prerelease, build: null, raw: '' }
}

/** Exclusive upper bound for a `^` range. */
function caretUpper(partial) {
  if (partial.major > 0) return version(partial.major + 1, 0, 0, [0])
  if (partial.minor > 0) return version(0, partial.minor + 1, 0, [0])
  return version(0, 0, partial.patch + 1, [0])
}

/** Exclusive upper bound for a `~` range. */
function tildeUpper(partial) {
  if (partial.minor === X) return version(partial.major + 1, 0, 0, [0])
  return version(partial.major, partial.minor + 1, 0, [0])
}

function lowerOf(partial) {
  return version(partial.major, partial.minor === X ? 0 : partial.minor, partial.patch === X ? 0 : partial.patch, partial.prerelease ?? [])
}

/**
 * Expand one alternative (e.g. `>=0.2.2-rc.1 <0.3.0-0`) into comparators.
 * @returns {Alternative | null}
 */
function expandAlternative(raw) {
  const text = raw.trim()
  if (text === '' || text === '*') return []

  const hyphen = HYPHEN_RE.exec(text)
  if (hyphen !== null) {
    const from = parsePartial(hyphen[1])
    const to = parsePartial(hyphen[2])
    if (from === null || to === null) return null
    const comparators = []
    if (from.major !== X) comparators.push({ op: '>=', version: lowerOf(from) })
    if (to.major !== X) {
      if (to.minor === X) comparators.push({ op: '<', version: version(to.major + 1, 0, 0, [0]) })
      else if (to.patch === X) comparators.push({ op: '<', version: version(to.major, to.minor + 1, 0, [0]) })
      else comparators.push({ op: '<=', version: lowerOf(to) })
    }
    return comparators
  }

  const comparators = []
  const parts = text.split(/\s+/).filter(Boolean)
  for (const part of parts) {
    const match = /^(\^|~|>=|<=|>|<|=)?(.*)$/.exec(part)
    if (match === null) return null
    const operator = match[1] ?? ''
    const target = match[2] ?? ''
    if (target === '') return null
    const partial = parsePartial(target)
    if (partial === null) return null
    if (partial.major === X) continue

    if (operator === '^') {
      comparators.push({ op: '>=', version: lowerOf(partial) })
      comparators.push({ op: '<', version: caretUpper(partial) })
      continue
    }
    if (operator === '~') {
      comparators.push({ op: '>=', version: lowerOf(partial) })
      comparators.push({ op: '<', version: tildeUpper(partial) })
      continue
    }
    if (operator === '>=') {
      comparators.push({ op: '>=', version: lowerOf(partial) })
      continue
    }
    if (operator === '>') {
      if (partial.patch === X && partial.minor === X) comparators.push({ op: '>=', version: version(partial.major + 1, 0, 0, [0]) })
      else if (partial.patch === X) comparators.push({ op: '>=', version: version(partial.major, partial.minor + 1, 0, [0]) })
      else comparators.push({ op: '>', version: lowerOf(partial) })
      continue
    }
    if (operator === '<') {
      if (partial.patch === X && partial.minor === X) comparators.push({ op: '<', version: version(partial.major, 0, 0, [0]) })
      else if (partial.patch === X) comparators.push({ op: '<', version: version(partial.major, partial.minor, 0, [0]) })
      else comparators.push({ op: '<', version: lowerOf(partial) })
      continue
    }
    if (operator === '<=') {
      if (partial.patch === X && partial.minor === X) comparators.push({ op: '<', version: version(partial.major + 1, 0, 0, [0]) })
      else if (partial.patch === X) comparators.push({ op: '<', version: version(partial.major, partial.minor + 1, 0, [0]) })
      else comparators.push({ op: '<=', version: lowerOf(partial) })
      continue
    }
    // Bare or `=`-prefixed version: exact when fully specified, otherwise an
    // x-range (`1` → >=1.0.0 <2.0.0-0).
    if (partial.minor === X) {
      comparators.push({ op: '>=', version: version(partial.major, 0, 0) })
      comparators.push({ op: '<', version: version(partial.major + 1, 0, 0, [0]) })
    } else if (partial.patch === X) {
      comparators.push({ op: '>=', version: version(partial.major, partial.minor, 0) })
      comparators.push({ op: '<', version: version(partial.major, partial.minor + 1, 0, [0]) })
    } else {
      comparators.push({ op: '=', version: lowerOf(partial) })
    }
  }
  return comparators
}

/**
 * Parse a range into alternatives. Returns `null` when the range uses syntax
 * this implementation does not model, so callers can report "unparseable"
 * instead of a misleading verdict.
 * @returns {Alternative[] | null}
 */
export function parseRange(range) {
  if (typeof range !== 'string') return null
  const text = range.trim()
  if (text === '') return null
  const alternatives = []
  for (const raw of text.split('||')) {
    const alternative = expandAlternative(raw)
    if (alternative === null) return null
    alternatives.push(alternative)
  }
  return alternatives
}

/** @returns {boolean} */
export function validRange(range) {
  return parseRange(range) !== null
}

function testComparator(comparator, candidate) {
  const result = compare(candidate, comparator.version)
  switch (comparator.op) {
    case '>=':
      return result >= 0
    case '>':
      return result > 0
    case '<':
      return result < 0
    case '<=':
      return result <= 0
    default:
      return result === 0
  }
}

/**
 * @param {string} candidateVersion
 * @param {string} range
 * @param {{ includePrerelease?: boolean }} [options]
 * @returns {boolean | null} `null` when the range cannot be parsed.
 */
export function satisfies(candidateVersion, range, options = {}) {
  const candidate = parse(candidateVersion)
  if (candidate === null) return null
  const alternatives = parseRange(range)
  if (alternatives === null) return null
  const includePrerelease = options.includePrerelease === true
  const candidateIsPrerelease = candidate.prerelease.length > 0

  for (const alternative of alternatives) {
    if (!alternative.every((comparator) => testComparator(comparator, candidate))) continue
    if (!candidateIsPrerelease || includePrerelease) return true
    const allowed = alternative.some((comparator) => {
      if (comparator.version.prerelease.length === 0) return false
      return comparator.version.major === candidate.major
        && comparator.version.minor === candidate.minor
        && comparator.version.patch === candidate.patch
    })
    if (allowed) return true
  }
  return false
}

/** Newest version in `versions` that satisfies `range`, or `null`. */
export function maxSatisfying(versions, range, options = {}) {
  let best = null
  for (const candidate of versions) {
    if (satisfies(candidate, range, options) !== true) continue
    if (best === null || compare(candidate, best) > 0) best = candidate
  }
  return best
}

/** Sort versions ascending (invalid versions are dropped). */
export function sort(versions) {
  return versions
    .map((item) => (typeof item === 'string' ? parse(item) : item))
    .filter((item) => item !== null)
    .sort(compare)
    .map(format)
}

/**
 * Whether a resolved version is strictly newer than every alternative's upper
 * bound — the "host moved on, plugin declared an older release line" direction.
 * Used to phrase the host-compatibility rule the way the market does.
 */
export function aboveAllUpperBounds(candidateVersion, range) {
  const candidate = parse(candidateVersion)
  const alternatives = parseRange(range)
  if (candidate === null || alternatives === null) return null
  return alternatives.every((alternative) => alternative.some((comparator) => {
    if (comparator.op !== '<' && comparator.op !== '<=') return false
    return compare(candidate, comparator.version) >= 0
  }))
}
