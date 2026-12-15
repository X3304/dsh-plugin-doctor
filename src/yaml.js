/**
 * A small block-YAML reader for cordis patch files.
 *
 * The doctor runs with zero runtime dependencies, so it carries its own YAML
 * reader. It models the subset that plugin bundle patches actually use:
 *
 * - documents separated by `---`
 * - block mappings and block sequences, nested by indentation
 * - plain / single-quoted / double-quoted scalars
 * - `true` / `false` / `null` / `~` and canonical numbers
 * - one-line flow sequences `[a, b]` and flow mappings `{a: 1}`
 * - directives such as `!!js` (the tag is stripped, the remainder is kept as text)
 *
 * Everything else — anchors, aliases, merge keys, multi-line block scalars,
 * multi-line plain scalars, tabs for indentation — raises a `YamlError` with the
 * line number instead of being silently misread. Callers turn that into a
 * diagnostic, so a file the reader cannot model is reported, never "passed".
 *
 * Line numbers are attached to parsed containers through a symbol so messages
 * can point at the offending line without wrapping every value.
 */

export const LOCATION = Symbol('dsh-plugin-doctor.yaml.location')

const UNSUPPORTED_PREFIXES = [
  ['&', 'anchors'],
  ['*', 'aliases'],
  ['<<', 'merge keys'],
  ['|', 'multi-line block scalars'],
  ['>', 'multi-line block scalars'],
]

export class YamlError extends Error {
  constructor(message, line) {
    super(line === null ? message : `${message} (line ${line})`)
    this.name = 'YamlError'
    this.line = line
  }
}

/** Line number a parsed map/sequence starts on, or `null` for scalars. */
export function lineOf(node) {
  if (node === null || typeof node !== 'object') return null
  const value = node[LOCATION]
  return typeof value === 'number' ? value : null
}

function attachLocation(node, line) {
  Object.defineProperty(node, LOCATION, {
    value: line,
    enumerable: false,
    configurable: true,
    writable: true,
  })
  return node
}

/** Index of the first `#` that starts a comment (outside quotes), or -1. */
function commentStart(text) {
  let single = false
  let double = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (double) {
      if (char === '\\') index += 1
      else if (char === '"') double = false
      continue
    }
    if (single) {
      if (char === "'") {
        if (text[index + 1] === "'") index += 1
        else single = false
      }
      continue
    }
    if (char === '"') double = true
    else if (char === "'") single = true
    else if (char === '#' && (index === 0 || /\s/.test(text[index - 1]))) return index
  }
  return -1
}

/** Split `key: value` on the first unquoted `:` followed by space or end. */
function splitKey(text) {
  let single = false
  let double = false
  let depth = 0
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (double) {
      if (char === '\\') index += 1
      else if (char === '"') double = false
      continue
    }
    if (single) {
      if (char === "'") {
        if (text[index + 1] === "'") index += 1
        else single = false
      }
      continue
    }
    if (char === '"') double = true
    else if (char === "'") single = true
    else if (char === '[' || char === '{') depth += 1
    else if (char === ']' || char === '}') depth -= 1
    else if (char === ':' && depth === 0) {
      const next = text[index + 1]
      if (next === undefined || next === ' ' || next === '\t') {
        return { key: text.slice(0, index).trim(), rest: text.slice(index + 1).trim() }
      }
    }
  }
  return null
}

function unescapeDouble(body) {
  return body.replace(/\\(u[0-9A-Fa-f]{4}|x[0-9A-Fa-f]{2}|.)/g, (whole, escape) => {
    switch (escape[0]) {
      case 'n':
        return '\n'
      case 't':
        return '\t'
      case 'r':
        return '\r'
      case 'b':
        return '\b'
      case 'f':
        return '\f'
      case '0':
        return '\0'
      case 'u':
      case 'x':
        return String.fromCharCode(Number.parseInt(escape.slice(1), 16))
      case '"':
        return '"'
      case '\\':
        return '\\'
      case '/':
        return '/'
      default:
        return whole
    }
  })
}

function parseQuoted(text, line) {
  if (text === '') return { value: '', length: 0 }
  const quote = text[0]
  let body = ''
  for (let index = 1; index < text.length; index += 1) {
    const char = text[index]
    if (quote === '"') {
      if (char === '\\') {
        body += char + (text[index + 1] ?? '')
        index += 1
        continue
      }
      if (char === '"') return { value: unescapeDouble(body), length: index + 1 }
      body += char
      continue
    }
    if (char === "'") {
      if (text[index + 1] === "'") {
        body += "'"
        index += 1
        continue
      }
      return { value: body, length: index + 1 }
    }
    body += char
  }
  throw new YamlError('unterminated quoted scalar', line)
}

function coerceScalar(text, line) {
  const value = text.trim()
  if (value === '') return null
  const quoted = value[0] === '"' || value[0] === "'" ? parseQuoted(value, line) : null
  if (quoted !== null) return quoted.value
  if (/^!!?[A-Za-z]/.test(value)) {
    const stripped = value.replace(/^!!?[A-Za-z0-9_.-]+\s*/, '')
    return stripped === '' ? null : coerceScalar(stripped, line)
  }
  if (value === '~' || value === 'null' || value === 'Null' || value === 'NULL') return null
  if (value === 'true' || value === 'True' || value === 'TRUE') return true
  if (value === 'false' || value === 'False' || value === 'FALSE') return false
  if (/^[+-]?(?:0|[1-9]\d*)$/.test(value)) return Number(value)
  if (/^[+-]?(?:0|[1-9]\d*)?\.\d+$/.test(value)) return Number(value)
  return value
}

function parseFlowSequence(body, line) {
  const items = []
  let depth = 0
  let start = 0
  let single = false
  let double = false
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index]
    if (double) {
      if (char === '\\') index += 1
      else if (char === '"') double = false
      continue
    }
    if (single) {
      if (char === "'") single = false
      continue
    }
    if (char === '"') double = true
    else if (char === "'") single = true
    else if (char === '[' || char === '{') depth += 1
    else if (char === ']' || char === '}') depth -= 1
    else if (char === ',' && depth === 0) {
      items.push(body.slice(start, index))
      start = index + 1
    }
  }
  items.push(body.slice(start))
  const values = items.map((item) => item.trim()).filter((item) => item !== '')
  return attachLocation(values.map((item) => coerceScalar(item, line)), line)
}

function parseFlowMapping(body, line) {
  const result = {}
  const entries = parseFlowSequence(body, line)
  for (const entry of entries) {
    if (typeof entry !== 'string') continue
    const pair = splitKey(entry)
    if (pair === null) throw new YamlError(`cannot read flow mapping entry "${entry}"`, line)
    result[pair.key] = parseInlineValue(pair.rest, line)
  }
  return attachLocation(result, line)
}

function parseInlineValue(text, line) {
  const value = text.trim()
  if (value.startsWith('[') && value.endsWith(']')) return parseFlowSequence(value.slice(1, -1), line)
  if (value.startsWith('{') && value.endsWith('}')) return parseFlowMapping(value.slice(1, -1), line)
  for (const [prefix, what] of UNSUPPORTED_PREFIXES) {
    if (value.startsWith(prefix) && prefix.length > 1) throw new YamlError(`YAML ${what} are not supported by this reader`, line)
    if (prefix.length === 1 && value.startsWith(prefix) && /^&[A-Za-z0-9_]|^\*[A-Za-z0-9_]|^[|>][+-]?\s*$/.test(value)) {
      throw new YamlError(`YAML ${what} are not supported by this reader`, line)
    }
  }
  if (/^[|>][+-]?\d*$/.test(value)) throw new YamlError('multi-line block scalars are not supported by this reader', line)
  return coerceScalar(value, line)
}

function readLines(text) {
  const raw = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  const lines = []
  for (let index = 0; index < raw.length; index += 1) {
    const number = index + 1
    const original = raw[index]
    const leading = /^[ \t]*/.exec(original)[0]
    if (leading.includes('\t')) throw new YamlError('tab character in indentation', number)
    const withoutComment = original.slice(0, commentStart(original) === -1 ? original.length : commentStart(original))
    const trimmed = withoutComment.replace(/\s+$/, '')
    const content = trimmed.slice(leading.length)
    if (content === '') continue
    lines.push({ number, indent: leading.length, text: content })
  }
  return lines
}

function parseSequence(state, indent) {
  const result = attachLocation([], state.lines[state.index].number)
  while (state.index < state.lines.length) {
    const line = state.lines[state.index]
    if (line.indent !== indent) break
    if (!(line.text === '-' || line.text.startsWith('- '))) break
    const rest = line.text === '-' ? '' : line.text.slice(2).trim()
    state.index += 1
    if (rest === '') {
      result.push(parseChild(state, indent))
      continue
    }
    const pair = splitKey(rest)
    if (pair === null) {
      result.push(parseInlineValue(rest, line.number))
      continue
    }
    const map = attachLocation({}, line.number)
    map[pair.key] = pair.rest === '' ? parseChild(state, indent) : parseInlineValue(pair.rest, line.number)
    const next = state.lines[state.index]
    if (next !== undefined && next.indent > indent) {
      const continuation = parseMapping(state, next.indent)
      for (const [key, value] of Object.entries(continuation)) map[key] = value
    }
    result.push(map)
  }
  return result
}

function parseMapping(state, indent) {
  const result = attachLocation({}, state.lines[state.index].number)
  while (state.index < state.lines.length) {
    const line = state.lines[state.index]
    if (line.indent !== indent) {
      if (line.indent > indent) throw new YamlError('unexpected indentation', line.number)
      break
    }
    if (line.text === '-' || line.text.startsWith('- ')) break
    const pair = splitKey(line.text)
    if (pair === null) throw new YamlError(`expected "key: value" but found "${line.text}"`, line.number)
    state.index += 1
    if (pair.rest === '') {
      result[pair.key] = parseChild(state, indent)
    } else {
      result[pair.key] = parseInlineValue(pair.rest, line.number)
    }
  }
  return result
}

function parseChild(state, parentIndent) {
  const next = state.lines[state.index]
  if (next === undefined || next.indent <= parentIndent) return null
  return parseBlock(state, next.indent)
}

function parseBlock(state, indent) {
  const line = state.lines[state.index]
  if (line.text === '-' || line.text.startsWith('- ')) return parseSequence(state, indent)
  return parseMapping(state, indent)
}

/**
 * Read every document in a YAML text.
 *
 * @param {string} text
 * @returns {{ documents: unknown[] }}
 * @throws {YamlError} on syntax this reader does not model
 */
export function parseYaml(text) {
  if (typeof text !== 'string') throw new TypeError('parseYaml() needs a string')
  const lines = readLines(text)
  const state = { lines, index: 0 }
  const documents = []
  let pending = []
  while (state.index < lines.length) {
    const line = lines[state.index]
    if (line.text === '---' || line.text.startsWith('--- ') || line.text === '...') {
      state.index += 1
      if (pending.length > 0) {
        documents.push(parseDocument(pending))
        pending = []
      }
      continue
    }
    pending.push(line)
    state.index += 1
  }
  if (pending.length > 0) documents.push(parseDocument(pending))
  if (documents.length === 0) throw new YamlError('empty YAML document', null)
  return { documents }
}

function parseDocument(lines) {
  const state = { lines, index: 0 }
  const first = lines[0]
  if (!(first.text === '-' || first.text.startsWith('- '))) {
    const pair = splitKey(first.text)
    if (pair === null) {
      state.index = 1
      if (state.index !== lines.length) throw new YamlError('unexpected content after scalar', lines[1].number)
      return parseInlineValue(first.text, first.number)
    }
  }
  return parseBlock(state, first.indent)
}
